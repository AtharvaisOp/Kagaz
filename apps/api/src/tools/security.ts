import { randomBytes } from 'node:crypto';
import { rm, stat, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import type {
  PdfPermissions,
  ProtectionMetadata,
  UnlockMetadata,
} from '@kagaz/shared-types';
import { checkAbort, HeavyToolError } from './errors.js';
import {
  DEFAULT_NATIVE_POLICY,
  runNative,
  type NativeRunner,
} from './nativeRunner.js';
import { pdfHeader, validatePdf } from './pdfValidation.js';
import { MAX_INPUT_BYTES } from './upload.js';

/**
 * qpdf only rewrites the file's object structure here (no rendering and no
 * embedded-code execution), so these limits follow compression's input size
 * while allowing longer documents than the Ghostscript-backed tools.
 */
export const SECURITY_POLICY = {
  inputBytes: MAX_INPUT_BYTES,
  outputBytes: DEFAULT_NATIVE_POLICY.limits.fileBytes,
  pages: 2000,
  timeoutMs: 30_000,
  requestTimeoutMs: 60_000,
  workspaceBytes: 96 * 1024 * 1024,
  limits: DEFAULT_NATIVE_POLICY.limits,
} as const;

/**
 * AES-256 (PDF 2.0, revision 6) truncates passwords to 127 UTF-8 bytes. A
 * byte limit keeps that truncation from silently making two passwords equal.
 */
export const MAX_PASSWORD_BYTES = 127;
// C0/C1 controls and line/paragraph separators would split qpdf's line-based
// argument and password files, and none can be typed reliably in a reader.
const FORBIDDEN_PASSWORD_CHARACTERS =
  // eslint-disable-next-line no-control-regex
  /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/;

const LONE_SURROGATE =
  /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

export function isValidPassword(value: string): boolean {
  const bytes = Buffer.byteLength(value, 'utf8');
  return (
    bytes >= 1 &&
    bytes <= MAX_PASSWORD_BYTES &&
    !LONE_SURROGATE.test(value) &&
    !FORBIDDEN_PASSWORD_CHARACTERS.test(value)
  );
}

export interface SecurityEngineOptions {
  readonly qpdf?: string;
  readonly runner?: NativeRunner;
}

export interface ProtectionRequest {
  readonly userPassword: string;
  /** Null: generate a random owner password that is never returned or stored. */
  readonly ownerPassword: string | null;
  readonly permissions: PdfPermissions;
}

/**
 * Secrets reach qpdf only through files inside the job's private (0700)
 * temporary directory, never through argv, which any local user can read in
 * /proc. Each file is created exclusively with mode 0600 and removed as soon
 * as the command that needs it finishes; workspace cleanup is the backstop.
 */
async function withSecretFile<T>(
  directory: string,
  content: string,
  use: (path: string) => Promise<T>,
): Promise<T> {
  // Ubuntu's AppArmor profile for /usr/bin/qpdf only lets it open .pdf, .qdf
  // and .json files under /tmp; an extensionless file is denied at open().
  const path = join(directory, `secret-${randomBytes(8).toString('hex')}.json`);
  try {
    await writeFile(path, content, {
      flag: 'wx',
      mode: 0o600,
    });
    return await use(path);
  } finally {
    await rm(path, { force: true });
  }
}

function yesNo(value: boolean): 'y' | 'n' {
  return value ? 'y' : 'n';
}

/**
 * A qpdf job (--job-json-file) that encrypts input into output. Passwords are
 * included, so it goes to a secret file. Job JSON needs no quoting for
 * passwords with spaces, dashes or a leading @, and its .json name is one
 * Ubuntu's qpdf AppArmor profile allows (see withSecretFile).
 */
export function encryptionJob(
  input: string,
  output: string,
  userPassword: string,
  ownerPassword: string,
  permissions: PdfPermissions,
): string {
  return JSON.stringify({
    inputFile: input,
    outputFile: output,
    encrypt: {
      userPassword,
      ownerPassword,
      '256bit': {
        print: permissions.print ? 'full' : 'none',
        extract: yesNo(permissions.copy),
        // Screen readers keep text access regardless of the copy setting.
        accessibility: 'y',
        modifyOther: yesNo(permissions.modify),
        assemble: yesNo(permissions.modify),
        annotate: yesNo(permissions.annotate),
        form: yesNo(permissions.annotate),
      },
    },
  });
}

/** A qpdf job file that opens inputFile with a password; see encryptionJob. */
function passwordJob(password: string, job: Record<string, string>): string {
  return JSON.stringify({ ...job, password });
}

function commandRunner(
  input: string,
  signal: AbortSignal,
  options: SecurityEngineOptions,
) {
  const runner = options.runner ?? runNative;
  const qpdf = options.qpdf ?? 'qpdf';
  const cwd = dirname(input);
  return {
    qpdf,
    cwd,
    run: (args: string[]) =>
      runner({
        executable: qpdf,
        args,
        cwd,
        signal,
        timeoutMs: SECURITY_POLICY.timeoutMs,
        limits: SECURITY_POLICY.limits,
      }),
  };
}

function rethrowSafe(error: unknown): never {
  if (
    error instanceof HeavyToolError &&
    (error.code === 'cancelled' || error.code === 'processing-timeout')
  )
    throw error;
  throw new HeavyToolError('processing-failed');
}

export async function protectPdf(
  input: string,
  output: string,
  request: ProtectionRequest,
  signal: AbortSignal,
  options: SecurityEngineOptions = {},
): Promise<{ path: string; metadata: ProtectionMetadata }> {
  if (
    !isValidPassword(request.userPassword) ||
    (request.ownerPassword !== null &&
      (!isValidPassword(request.ownerPassword) ||
        request.ownerPassword === request.userPassword))
  )
    throw new HeavyToolError('invalid-password');
  const { qpdf, cwd, run } = commandRunner(input, signal, options);
  const originalBytes = await pdfHeader(input, SECURITY_POLICY.inputBytes);
  // Rejects already-encrypted, damaged (including recoverable) and oversized input.
  const pages = await validatePdf(
    input,
    signal,
    (_executable, args) => run(args),
    qpdf,
    SECURITY_POLICY.pages,
  );
  // Without a separate owner password, anyone holding the open password could
  // lift the restrictions. 32 random bytes make them binding for compliant readers.
  const ownerPassword =
    request.ownerPassword ?? randomBytes(32).toString('base64url');
  const encrypted = await withSecretFile(
    cwd,
    encryptionJob(
      input,
      output,
      request.userPassword,
      ownerPassword,
      request.permissions,
    ),
    (jobFile) => run([`--job-json-file=${jobFile}`]),
  );
  // Exit 3 means qpdf finished with warnings (some builds warn about their
  // crypto setup); the output is verified strictly below either way.
  if (encrypted.exitCode !== 0 && encrypted.exitCode !== 3)
    throw new HeavyToolError('processing-failed');
  let outputBytes: number;
  try {
    outputBytes = await pdfHeader(output, SECURITY_POLICY.outputBytes);
    // The result must be encrypted, refuse to open without a password, and
    // open with the user password to the same number of pages.
    if ((await run(['--is-encrypted', output])).exitCode !== 0)
      throw new HeavyToolError('processing-failed');
    if ((await run(['--requires-password', output])).exitCode !== 0)
      throw new HeavyToolError('processing-failed');
    const reopened = await withSecretFile(
      cwd,
      passwordJob(request.userPassword, {
        inputFile: output,
        showNpages: '',
      }),
      (file) => run([`--job-json-file=${file}`]),
    );
    if (reopened.exitCode !== 0 || Number(reopened.stdout.trim()) !== pages)
      throw new HeavyToolError('processing-failed');
  } catch (error) {
    rethrowSafe(error);
  }
  checkAbort(signal);
  if ((await stat(output)).size !== outputBytes)
    throw new HeavyToolError('processing-failed');
  return {
    path: output,
    metadata: { originalBytes, outputBytes, pages, encryption: 'aes-256' },
  };
}

export async function unlockPdf(
  input: string,
  output: string,
  password: string,
  signal: AbortSignal,
  options: SecurityEngineOptions = {},
): Promise<{ path: string; metadata: UnlockMetadata }> {
  if (!isValidPassword(password)) throw new HeavyToolError('invalid-password');
  const { qpdf, cwd, run } = commandRunner(input, signal, options);
  const originalBytes = await pdfHeader(input, SECURITY_POLICY.inputBytes);
  checkAbort(signal);
  const encrypted = await run(['--is-encrypted', input]);
  if (encrypted.exitCode === 2) throw new HeavyToolError('not-encrypted');
  if (encrypted.exitCode !== 0) throw new HeavyToolError('invalid-pdf');
  // Each step is a qpdf job file holding the password, so it never reaches
  // argv. 3: encrypted and the supplied password opens it (as user or owner).
  // 0: a password is still required, so the supplied one is wrong. This holds
  // even for files with an empty user password: removing their restrictions
  // requires the real owner password.
  const runJob = (job: Record<string, string>) =>
    withSecretFile(cwd, passwordJob(password, job), (file) =>
      run([`--job-json-file=${file}`]),
    );
  const check = await runJob({ inputFile: input, requiresPassword: '' });
  if (check.exitCode === 0) throw new HeavyToolError('wrong-password');
  if (check.exitCode !== 3) throw new HeavyToolError('invalid-pdf');
  const pageInfo = await runJob({ inputFile: input, showNpages: '' });
  const pages = Number(pageInfo.stdout.trim());
  if (pageInfo.exitCode !== 0 || !Number.isInteger(pages) || pages < 1)
    throw new HeavyToolError('invalid-pdf');
  if (pages > SECURITY_POLICY.pages)
    throw new HeavyToolError('unsupported-pdf', 'page-limit');
  // Exit 3 means qpdf recovered from warnings; the output is checked strictly below.
  const decrypted = await runJob({
    inputFile: input,
    decrypt: '',
    outputFile: output,
  });
  if (decrypted.exitCode !== 0 && decrypted.exitCode !== 3)
    throw new HeavyToolError('processing-failed');
  let outputBytes: number;
  try {
    outputBytes = await pdfHeader(output, SECURITY_POLICY.outputBytes);
    if (
      (await validatePdf(
        output,
        signal,
        (_executable, args) => run(args),
        qpdf,
        SECURITY_POLICY.pages,
      )) !== pages
    )
      throw new HeavyToolError('processing-failed');
  } catch (error) {
    rethrowSafe(error);
  }
  checkAbort(signal);
  if ((await stat(output)).size !== outputBytes)
    throw new HeavyToolError('processing-failed');
  return { path: output, metadata: { originalBytes, outputBytes, pages } };
}
