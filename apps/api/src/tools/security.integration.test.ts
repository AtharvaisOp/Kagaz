import {
  mkdtemp,
  readFile,
  readdir,
  rename,
  rm,
  stat,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PDFDocument } from 'pdf-lib';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { runNative, type NativeRequest } from './nativeRunner.js';
import {
  SECURITY_POLICY,
  encryptionJob,
  isValidPassword,
  protectPdf,
  unlockPdf,
  type ProtectionRequest,
} from './security.js';
import { createTempWorkspace } from './workspace.js';

const qpdf = process.env.QPDF_PATH ?? 'qpdf';
let root: string;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'kagaz-security-'));
});
afterEach(async () => {
  expect(await readdir(root)).toEqual([]);
  await rm(root, { recursive: true, force: true });
});

async function samplePdf(pages = 2): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  for (let index = 0; index < pages; index++)
    doc.addPage().drawText(`Page ${index + 1}`);
  return doc.save();
}

const signal = () => new AbortController().signal;
const allowAll = { print: true, copy: true, modify: true, annotate: true };

/** Records every native call and the state of secret files while it runs. */
function recordingRunner() {
  const calls: {
    args: readonly string[];
    secretModes: number[];
  }[] = [];
  const runner = async (request: NativeRequest) => {
    const secretModes: number[] = [];
    for (const name of await readdir(request.cwd))
      if (name.startsWith('secret-')) {
        // Ubuntu's qpdf AppArmor profile only opens .pdf, .qdf and .json.
        expect(name).toMatch(/\.json$/);
        secretModes.push((await stat(join(request.cwd, name))).mode & 0o777);
      }
    calls.push({ args: request.args, secretModes });
    return runNative(request);
  };
  return { calls, runner };
}

async function qpdfRun(args: string[], cwd: string) {
  return runNative({ executable: qpdf, args, cwd, signal: signal() });
}

describe('password validation', () => {
  it('accepts printable Unicode up to 127 UTF-8 bytes only', () => {
    expect(isValidPassword('a')).toBe(true);
    expect(isValidPassword(' spaced pass ')).toBe(true);
    expect(isValidPassword('pässwörd-密码')).toBe(true);
    expect(isValidPassword('x'.repeat(127))).toBe(true);
    expect(isValidPassword('x'.repeat(128))).toBe(false);
    expect(isValidPassword('é'.repeat(64))).toBe(false);
    expect(isValidPassword('')).toBe(false);
    for (const control of ['\n', '\r', '\t', '\u0000', '\u007f', '\u0085'])
      expect(isValidPassword(`ab${control}cd`)).toBe(false);
    expect(isValidPassword('ab cd')).toBe(false);
    expect(isValidPassword('ab\ud800cd')).toBe(false);
  });
});

describe('qpdf encryption under the production limits', () => {
  // Diagnostic for platform differences: the service hides native output, so
  // a failure here reports qpdf's own exit status and messages (test
  // passwords only) instead of a bare processing-failed.
  it('encrypts and reopens through job files under the service resource limits', async () => {
    const input = join(root, 'in.pdf');
    const jobFile = join(root, 'job.json');
    const output = join(root, 'out.pdf');
    await writeFile(input, await samplePdf(1));
    await writeFile(
      jobFile,
      encryptionJob(input, output, 'user-test', 'owner-test', allowAll),
      { mode: 0o600 },
    );
    try {
      const result = await runNative({
        executable: qpdf,
        args: [`--job-json-file=${jobFile}`],
        cwd: root,
        signal: signal(),
        timeoutMs: SECURITY_POLICY.timeoutMs,
        limits: SECURITY_POLICY.limits,
      });
      expect(
        [0, 3],
        `qpdf exited ${result.exitCode}: ${result.stderr || result.stdout}`,
      ).toContain(result.exitCode);
      await writeFile(
        jobFile,
        JSON.stringify({
          inputFile: output,
          password: 'user-test',
          showNpages: '',
        }),
        { mode: 0o600 },
      );
      const reopened = await runNative({
        executable: qpdf,
        args: [`--job-json-file=${jobFile}`],
        cwd: root,
        signal: signal(),
        timeoutMs: SECURITY_POLICY.timeoutMs,
        limits: SECURITY_POLICY.limits,
      });
      expect(
        reopened.stdout.trim(),
        `qpdf exited ${reopened.exitCode}: ${reopened.stderr}`,
      ).toBe('1');
    } finally {
      await rm(input, { force: true });
      await rm(jobFile, { force: true });
      await rm(output, { force: true });
    }
  });
});

describe('real qpdf protect and unlock', () => {
  it('round-trips with AES-256, keeps secrets out of argv and removes secret files', async () => {
    const userPassword = ' --open me @now ';
    const ownerPassword = 'owner-Ω-secret';
    const protectJob = await createTempWorkspace(root);
    const unlockJob = await createTempWorkspace(root);
    try {
      await writeFile(protectJob.input, await samplePdf(2));
      const protectCalls = recordingRunner();
      const request: ProtectionRequest = {
        userPassword,
        ownerPassword,
        permissions: {
          print: false,
          copy: false,
          modify: false,
          annotate: true,
        },
      };
      const protectedPdf = await protectPdf(
        protectJob.input,
        protectJob.output,
        request,
        signal(),
        { qpdf, runner: protectCalls.runner },
      );
      expect(protectedPdf.metadata).toMatchObject({
        pages: 2,
        encryption: 'aes-256',
      });
      // Every argument list is free of both passwords; the encrypt step used
      // a job file that existed with mode 0600 only while qpdf ran.
      for (const call of protectCalls.calls)
        for (const arg of call.args) {
          expect(arg).not.toContain(userPassword.trim());
          expect(arg).not.toContain(ownerPassword);
        }
      const encryptCall = protectCalls.calls.find((call) =>
        call.args.some((arg) => arg.startsWith('--job-json-file=')),
      );
      expect(encryptCall?.secretModes).toEqual([0o600]);
      expect((await readdir(protectJob.directory)).sort()).toEqual([
        'input.pdf',
        'output.pdf',
      ]);

      // qpdf, like pdf.js, refuses to open the result without a password.
      expect(
        (await qpdfRun(['--requires-password', protectJob.output], root))
          .exitCode,
      ).toBe(0);
      const shown = await qpdfRun(
        [`--password=${ownerPassword}`, '--show-encryption', protectJob.output],
        root,
      );
      expect(shown.stdout).toContain('Supplied password is owner password');
      expect(shown.stdout).toContain('R = 6');
      expect(shown.stdout).toContain('print high resolution: not allowed');
      expect(shown.stdout).toContain('extract for any purpose: not allowed');
      expect(shown.stdout).toContain('modify annotations: allowed');
      expect(shown.stdout).toContain('modify other: not allowed');
      expect(shown.stdout).toContain('file encryption method: AESv3');

      await writeFile(unlockJob.input, await readFile(protectJob.output));
      const unlockCalls = recordingRunner();
      const unlocked = await unlockPdf(
        unlockJob.input,
        unlockJob.output,
        userPassword,
        signal(),
        { qpdf, runner: unlockCalls.runner },
      );
      expect(unlocked.metadata.pages).toBe(2);
      for (const call of unlockCalls.calls)
        for (const arg of call.args)
          expect(arg).not.toContain(userPassword.trim());
      expect(
        (await qpdfRun(['--is-encrypted', unlockJob.output], root)).exitCode,
      ).toBe(2);
      const reloaded = await PDFDocument.load(await readFile(unlockJob.output));
      expect(reloaded.getPageCount()).toBe(2);
      expect((await readdir(unlockJob.directory)).sort()).toEqual([
        'input.pdf',
        'output.pdf',
      ]);
    } finally {
      await protectJob.cleanup();
      await unlockJob.cleanup();
    }
  }, 30_000);

  it('generates an unknown owner password so the open password cannot lift restrictions', async () => {
    const job = await createTempWorkspace(root);
    try {
      await writeFile(job.input, await samplePdf(1));
      await protectPdf(
        job.input,
        job.output,
        {
          userPassword: 'reader',
          ownerPassword: null,
          permissions: { ...allowAll, print: false },
        },
        signal(),
        { qpdf },
      );
      const shown = await qpdfRun(
        ['--password=reader', '--show-encryption', job.output],
        root,
      );
      expect(shown.stdout).toContain('Supplied password is user password');
      expect(shown.stdout).toContain('print high resolution: not allowed');
    } finally {
      await job.cleanup();
    }
  }, 20_000);

  it('maps a wrong password to wrong-password and leaves no files behind', async () => {
    const job = await createTempWorkspace(root);
    try {
      await writeFile(job.input, await samplePdf(1));
      await protectPdf(
        job.input,
        job.output,
        { userPassword: 'right', ownerPassword: null, permissions: allowAll },
        signal(),
        { qpdf },
      );
      await rename(job.output, job.input);
      await expect(
        unlockPdf(job.input, job.output, 'wrong', signal(), { qpdf }),
      ).rejects.toMatchObject({ code: 'wrong-password' });
      expect(await readdir(job.directory)).toEqual(['input.pdf']);
    } finally {
      await job.cleanup();
    }
  }, 20_000);

  it('requires the owner password for files that open without one', async () => {
    const job = await createTempWorkspace(root);
    try {
      await writeFile(job.input, await samplePdf(1));
      await qpdfRun(
        [
          '--encrypt',
          '--user-password=',
          '--owner-password=owner',
          '--bits=256',
          '--print=none',
          '--',
          job.input,
          job.output,
        ],
        job.directory,
      );
      await rename(job.output, job.input);
      await expect(
        unlockPdf(job.input, job.output, 'guess', signal(), { qpdf }),
      ).rejects.toMatchObject({ code: 'wrong-password' });
      const unlocked = await unlockPdf(
        job.input,
        job.output,
        'owner',
        signal(),
        { qpdf },
      );
      expect(unlocked.metadata.pages).toBe(1);
    } finally {
      await job.cleanup();
    }
  }, 20_000);

  it('rejects unencrypted input for unlock and encrypted input for protect', async () => {
    const job = await createTempWorkspace(root);
    try {
      await writeFile(job.input, await samplePdf(1));
      await expect(
        unlockPdf(job.input, job.output, 'any', signal(), { qpdf }),
      ).rejects.toMatchObject({ code: 'not-encrypted' });
      await protectPdf(
        job.input,
        job.output,
        { userPassword: 'one', ownerPassword: null, permissions: allowAll },
        signal(),
        { qpdf },
      );
      await rename(job.output, job.input);
      await expect(
        protectPdf(
          job.input,
          job.output,
          { userPassword: 'two', ownerPassword: null, permissions: allowAll },
          signal(),
          { qpdf },
        ),
      ).rejects.toMatchObject({ code: 'unsupported-pdf' });
    } finally {
      await job.cleanup();
    }
  }, 20_000);

  it('rejects invalid or identical passwords before running qpdf', async () => {
    const calls: unknown[] = [];
    const runner = async (request: NativeRequest) => {
      calls.push(request);
      return runNative(request);
    };
    for (const request of [
      { userPassword: '', ownerPassword: null },
      { userPassword: 'a\nb', ownerPassword: null },
      { userPassword: 'same', ownerPassword: 'same' },
      { userPassword: 'ok', ownerPassword: 'x'.repeat(200) },
    ])
      await expect(
        protectPdf(
          join(root, 'missing.pdf'),
          join(root, 'out.pdf'),
          { ...request, permissions: allowAll },
          signal(),
          { qpdf, runner },
        ),
      ).rejects.toMatchObject({ code: 'invalid-password' });
    await expect(
      unlockPdf(
        join(root, 'missing.pdf'),
        join(root, 'out.pdf'),
        'a\tb',
        signal(),
        {
          qpdf,
          runner,
        },
      ),
    ).rejects.toMatchObject({ code: 'invalid-password' });
    expect(calls).toEqual([]);
  });
});
