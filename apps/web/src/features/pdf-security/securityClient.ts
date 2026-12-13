import type {
  PdfPermissions,
  ProtectionMetadata,
  UnlockMetadata,
} from '@kagaz/shared-types';
import {
  HeavyPdfError,
  uploadHeavyPdf,
} from '../pdf-heavy-tools/uploadHeavyPdf';

export const MAX_SECURITY_INPUT_BYTES = 20 * 1024 * 1024;
/** AES-256 PDF passwords are limited to 127 UTF-8 bytes; the server enforces it too. */
export const MAX_PASSWORD_BYTES = 127;
// eslint-disable-next-line no-control-regex
const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/;

/** Local check mirroring the server's rule, so most mistakes never upload. */
export function passwordProblem(value: string): string | null {
  if (value.length === 0) return 'Enter a password.';
  if (CONTROL_CHARACTERS.test(value))
    return 'Passwords cannot contain tabs, line breaks or other control characters.';
  if (new TextEncoder().encode(value).byteLength > MAX_PASSWORD_BYTES)
    return 'Use at most 127 characters (fewer for accented or non-Latin characters).';
  return null;
}

export function validateProtection(
  userPassword: string,
  confirmation: string,
  ownerPassword: string,
): {
  readonly user: string | null;
  readonly confirm: string | null;
  readonly owner: string | null;
} {
  return {
    user: passwordProblem(userPassword),
    confirm:
      confirmation === userPassword ? null : 'The passwords do not match.',
    owner:
      ownerPassword === ''
        ? null
        : (passwordProblem(ownerPassword) ??
          (ownerPassword === userPassword
            ? 'Use a different password from the open password.'
            : null)),
  };
}

const COMMON_ERRORS: Readonly<Record<string, string>> = {
  'invalid-request': 'The server could not read the request. Please retry.',
  'invalid-password':
    'The server rejected the password. Use 1–127 characters without line breaks.',
  'file-too-large': 'This tool supports PDFs up to 20 MiB.',
  'invalid-pdf': 'This PDF is damaged or cannot be safely read by the server.',
  'processing-timeout': 'The server took too long. Try a smaller PDF or retry.',
  'server-busy': 'The server is busy. Please try again in a moment.',
  'processing-failed':
    'The server could not safely process this PDF. Your workspace is intact.',
  cancelled: 'The request was cancelled.',
};

export const PROTECT_ERRORS: Readonly<Record<string, string>> = {
  ...COMMON_ERRORS,
  'unsupported-pdf':
    'This PDF cannot be protected. Documents up to 2,000 pages are supported.',
};
const PROTECT_REASONS = {
  'unsupported-pdf': {
    encrypted: 'This PDF is already encrypted. Unlock it first.',
    'page-limit': 'Protection supports documents up to 2,000 pages.',
  },
};

export const UNLOCK_ERRORS: Readonly<Record<string, string>> = {
  ...COMMON_ERRORS,
  'wrong-password':
    'That password is incorrect. Check it and try again; passwords are case-sensitive.',
  'not-encrypted':
    'This PDF is not password-protected. You can open it in Kagaz directly.',
  'unsupported-pdf': 'Unlocking supports documents up to 2,000 pages.',
};

function readCommonMetadata(
  headers: Headers,
  originalBytes: number,
  actualBytes: number,
) {
  const value = (name: string) =>
    headers.get(name) === null ? NaN : Number(headers.get(name));
  const outputBytes = value('X-Kagaz-Output-Bytes');
  const pages = value('X-Kagaz-Pages');
  if (
    value('X-Kagaz-Original-Bytes') !== originalBytes ||
    !Number.isSafeInteger(outputBytes) ||
    outputBytes < 8 ||
    outputBytes > 40 * 1024 * 1024 ||
    outputBytes !== actualBytes ||
    !Number.isInteger(pages) ||
    pages < 1 ||
    pages > 2000
  )
    throw new HeavyPdfError(
      'The server returned an incomplete result. Please retry.',
    );
  return { originalBytes, outputBytes, pages };
}

export function readProtectionMetadata(
  headers: Headers,
  originalBytes: number,
  actualBytes: number,
): ProtectionMetadata {
  const common = readCommonMetadata(headers, originalBytes, actualBytes);
  if (headers.get('X-Kagaz-Encryption') !== 'aes-256')
    throw new HeavyPdfError(
      'The server returned an incomplete result. Please retry.',
    );
  return { ...common, encryption: 'aes-256' };
}

export function readUnlockMetadata(
  headers: Headers,
  originalBytes: number,
  actualBytes: number,
): UnlockMetadata {
  return readCommonMetadata(headers, originalBytes, actualBytes);
}

async function bounded<T>(
  signal: AbortSignal,
  run: (signal: AbortSignal) => Promise<T>,
): Promise<T> {
  const limited = AbortSignal.any([signal, AbortSignal.timeout(90_000)]);
  try {
    return await run(limited);
  } catch (error) {
    if (limited.aborted && !signal.aborted)
      throw new HeavyPdfError(COMMON_ERRORS['processing-timeout']);
    throw error;
  }
}

export interface ProtectSelection {
  readonly userPassword: string;
  /** Empty: the server generates a random owner password nobody learns. */
  readonly ownerPassword: string;
  readonly permissions: PdfPermissions;
}

export function uploadProtection(
  bytes: Uint8Array,
  selection: ProtectSelection,
  signal: AbortSignal,
  onProcessing: () => void,
  apiUrl = import.meta.env.VITE_API_URL ?? '',
): Promise<{ bytes: Uint8Array; metadata: ProtectionMetadata }> {
  const flag = (value: boolean) => (value ? 'true' : 'false');
  return bounded(signal, (limited) =>
    uploadHeavyPdf({
      bytes,
      field: 'userPassword',
      value: selection.userPassword,
      extraFields: {
        ...(selection.ownerPassword
          ? { ownerPassword: selection.ownerPassword }
          : {}),
        print: flag(selection.permissions.print),
        copy: flag(selection.permissions.copy),
        modify: flag(selection.permissions.modify),
        annotate: flag(selection.permissions.annotate),
      },
      signal: limited,
      onProcessing,
      apiUrl,
      operation: 'protect',
      maximumInput: MAX_SECURITY_INPUT_BYTES,
      sizeHeader: 'X-Kagaz-Output-Bytes',
      errors: PROTECT_ERRORS,
      errorReasons: PROTECT_REASONS,
      validate: (headers, size) =>
        readProtectionMetadata(headers, bytes.byteLength, size),
    }),
  );
}

export function uploadUnlock(
  file: File,
  password: string,
  signal: AbortSignal,
  onProcessing: () => void,
  apiUrl = import.meta.env.VITE_API_URL ?? '',
): Promise<{ bytes: Uint8Array; metadata: UnlockMetadata }> {
  return bounded(signal, (limited) =>
    uploadHeavyPdf({
      file,
      // The real filename stays on this device.
      uploadFilename: 'selected-document.pdf',
      extraFields: { password },
      signal: limited,
      onProcessing,
      apiUrl,
      operation: 'unlock',
      maximumInput: MAX_SECURITY_INPUT_BYTES,
      sizeHeader: 'X-Kagaz-Output-Bytes',
      errors: UNLOCK_ERRORS,
      validate: (headers, size) => readUnlockMetadata(headers, file.size, size),
    }),
  );
}

/** "report.pdf" → "report-unlocked.pdf", computed locally. */
export function unlockedFileName(name: string): string {
  const base = name.replace(/\.pdf$/i, '').trim() || 'document';
  return `${base}-unlocked.pdf`;
}
