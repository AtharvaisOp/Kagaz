import busboy from 'busboy';
import { createWriteStream } from 'node:fs';
import { pipeline } from 'node:stream/promises';
import { Transform } from 'node:stream';
import type { Request } from 'express';
import type {
  CompressionPreset,
  OcrOptions,
  OfficeFormat,
  PdfPermissions,
} from '@kagaz/shared-types';
import { checkAbort, HeavyToolError } from './errors.js';

export const MAX_INPUT_BYTES = 20 * 1024 * 1024;
export const MAX_OCR_INPUT_BYTES = 10 * 1024 * 1024;
export const MAX_CONVERSION_INPUT_BYTES = 10 * 1024 * 1024;
export function isPreset(value: string): value is CompressionPreset {
  return (
    value === 'high-quality' || value === 'balanced' || value === 'maximum'
  );
}

export type ToolOperation =
  'compress' | 'ocr' | 'convert-to-pdf' | 'protect' | 'unlock';

const PASSWORD_FIELDS = new Set(['userPassword', 'ownerPassword', 'password']);
const SECURITY_FIELDS: Readonly<
  Record<'protect' | 'unlock', readonly string[]>
> = {
  protect: [
    'userPassword',
    'ownerPassword',
    'print',
    'copy',
    'modify',
    'annotate',
  ],
  unlock: ['password'],
};

export type UploadSelection =
  | { readonly operation: 'compress'; readonly preset: CompressionPreset }
  | ({ readonly operation: 'ocr' } & OcrOptions)
  | {
      readonly operation: 'convert-to-pdf';
      readonly declaredFormat: OfficeFormat | null;
    }
  | {
      readonly operation: 'protect';
      readonly userPassword: string;
      readonly ownerPassword: string | null;
      readonly permissions: PdfPermissions;
    }
  | { readonly operation: 'unlock'; readonly password: string };

/** Streams one bounded part to disk. All writes settle before cleanup can begin. */
export async function receiveUpload(
  request: Request,
  path: string,
  signal: AbortSignal,
  operation: ToolOperation = 'compress',
): Promise<UploadSelection> {
  checkAbort(signal);
  const security =
    operation === 'protect' || operation === 'unlock' ? operation : null;
  const maximum =
    operation === 'convert-to-pdf'
      ? MAX_CONVERSION_INPUT_BYTES
      : operation === 'ocr'
        ? MAX_OCR_INPUT_BYTES
        : MAX_INPUT_BYTES;
  const MAX_BODY_BYTES = maximum + 64 * 1024;
  if (Number(request.headers['content-length']) > MAX_BODY_BYTES)
    throw new HeavyToolError('file-too-large');
  let parser: ReturnType<typeof busboy>;
  try {
    parser = busboy({
      headers: request.headers,
      limits: {
        files: 1,
        fields: security
          ? SECURITY_FIELDS[security].length
          : operation === 'convert-to-pdf'
            ? 0
            : operation === 'ocr'
              ? 4
              : 1,
        // Busboy emits partsLimit upon reaching the count, including the last part.
        parts: security
          ? SECURITY_FIELDS[security].length + 2
          : operation === 'convert-to-pdf'
            ? 2
            : operation === 'ocr'
              ? 6
              : 3,
        fileSize: maximum + 1,
        // Passwords are at most 127 UTF-8 bytes; longer values arrive truncated
        // and are rejected below rather than silently shortened.
        fieldSize: security ? 256 : 32,
        // Busboy 1.6 multipart headers use its fixed 16 KiB parser bound;
        // fieldNameSize/headerPairs options do not change that implementation.
        // Exact part names below and the total-body counter provide our bounds.
      },
    });
  } catch {
    throw new HeavyToolError('invalid-request');
  }
  let bytes = 0,
    fileCount = 0;
  let preset: CompressionPreset | 'eng' | undefined;
  let declaredFormat: OfficeFormat | null = null;
  const ocrFields = new Map<string, string>();
  const securityFields = new Map<string, string>();
  let failure: unknown;
  const writes: Promise<void>[] = [];
  const counter = new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      bytes += chunk.length;
      callback(
        bytes > MAX_BODY_BYTES ? new HeavyToolError('file-too-large') : null,
        chunk,
      );
    },
  });
  const fail = (error: unknown) => {
    failure ??= error;
    // Busboy mutates its current file after emitting limit/field events.
    // Defer destruction to avoid reentering its parser mid-callback.
    queueMicrotask(() => parser.destroy());
  };
  const abort = () =>
    fail(
      signal.reason instanceof HeavyToolError
        ? signal.reason
        : new HeavyToolError('cancelled'),
    );
  signal.addEventListener('abort', abort, { once: true });
  const uploadDeadline = setTimeout(
    () => fail(new HeavyToolError('processing-timeout')),
    30_000,
  );
  parser.on('file', (name, file, info) => {
    fileCount += 1;
    if (name !== 'file') {
      file.resume();
      fail(new HeavyToolError('invalid-request'));
      return;
    }
    if (operation === 'convert-to-pdf') {
      const match = /\.([a-z0-9]+)$/i.exec(info.filename ?? '');
      const extension = match?.[1]?.toLowerCase();
      declaredFormat =
        extension === 'docx' || extension === 'pptx' || extension === 'xlsx'
          ? extension
          : null;
    }
    file.on('limit', () => fail(new HeavyToolError('file-too-large')));
    // The extension is only a consistency claim; package inspection is authoritative.
    writes.push(
      pipeline(file, createWriteStream(path, { flags: 'wx', mode: 0o600 }), {
        signal,
      }).catch((error: unknown) => {
        fail(error);
      }),
    );
  });
  parser.on('field', (name, value, info) => {
    if (security) {
      // Field values may be secrets: never log or echo them.
      if (
        !SECURITY_FIELDS[security].includes(name) ||
        securityFields.has(name) ||
        info.nameTruncated
      )
        fail(new HeavyToolError('invalid-request'));
      else if (PASSWORD_FIELDS.has(name)) {
        if (info.valueTruncated) fail(new HeavyToolError('invalid-password'));
        else securityFields.set(name, value);
      } else if ((value !== 'true' && value !== 'false') || info.valueTruncated)
        fail(new HeavyToolError('invalid-request'));
      else securityFields.set(name, value);
      return;
    }
    if (operation === 'ocr' && name !== 'language') {
      // Optional OCR switches: each fixed name once, each with a fixed value set.
      const allowed: Readonly<Record<string, readonly string[]>> = {
        mode: ['skip', 'redo', 'force'],
        deskew: ['true', 'false'],
        rotate: ['true', 'false'],
      };
      if (
        !allowed[name]?.includes(value) ||
        ocrFields.has(name) ||
        info.valueTruncated ||
        info.nameTruncated
      )
        fail(new HeavyToolError('invalid-request'));
      else ocrFields.set(name, value);
      return;
    }
    if (
      name !== (operation === 'ocr' ? 'language' : 'preset') ||
      preset ||
      info.valueTruncated ||
      info.nameTruncated
    ) {
      fail(new HeavyToolError('invalid-request'));
      return;
    }
    if (operation === 'ocr') {
      if (value !== 'eng') fail(new HeavyToolError('unsupported-language'));
      else preset = value;
    } else if (isPreset(value)) preset = value;
    else fail(new HeavyToolError('invalid-request'));
  });
  parser.on('filesLimit', () => fail(new HeavyToolError('invalid-request')));
  parser.on('fieldsLimit', () => fail(new HeavyToolError('invalid-request')));
  parser.on('partsLimit', () => fail(new HeavyToolError('invalid-request')));
  parser.on('error', () => {
    // Some Busboy header errors are emitted directly without destroying the
    // parser. Explicit deferred destruction guarantees close and prompt cleanup.
    fail(new HeavyToolError('invalid-request'));
  });
  counter.on('error', fail);
  const requestError = () => fail(new HeavyToolError('cancelled'));
  request.on('error', requestError);
  try {
    await new Promise<void>((resolve) => {
      parser.once('close', resolve);
      request.pipe(counter).pipe(parser);
      if (signal.aborted) abort();
    });
  } finally {
    clearTimeout(uploadDeadline);
    signal.removeEventListener('abort', abort);
    request.removeListener('error', requestError);
    request.unpipe(counter);
    counter.unpipe(parser);
    counter.destroy();
    parser.destroy();
    await Promise.all(writes);
  }
  checkAbort(signal);
  if (failure)
    throw failure instanceof HeavyToolError
      ? failure
      : new HeavyToolError('invalid-request');
  if (security) {
    if (fileCount !== 1) throw new HeavyToolError('invalid-request');
    if (security === 'unlock') {
      const password = securityFields.get('password');
      if (password === undefined) throw new HeavyToolError('invalid-request');
      return { operation: 'unlock', password };
    }
    const userPassword = securityFields.get('userPassword');
    const flags = ['print', 'copy', 'modify', 'annotate'].map((name) =>
      securityFields.get(name),
    );
    if (userPassword === undefined || flags.some((flag) => flag === undefined))
      throw new HeavyToolError('invalid-request');
    const [print, copy, modify, annotate] = flags.map(
      (flag) => flag === 'true',
    );
    // An empty owner field means "generate one"; the engine validates both.
    const owner = securityFields.get('ownerPassword');
    return {
      operation: 'protect',
      userPassword,
      ownerPassword: owner === undefined || owner === '' ? null : owner,
      permissions: {
        print: print === true,
        copy: copy === true,
        modify: modify === true,
        annotate: annotate === true,
      },
    };
  }
  if (fileCount !== 1 || (operation !== 'convert-to-pdf' && !preset))
    throw new HeavyToolError('invalid-request');
  if (operation === 'convert-to-pdf') return { operation, declaredFormat };
  if (operation === 'ocr') {
    if (preset !== 'eng') throw new HeavyToolError('invalid-request');
    const mode = ocrFields.get('mode') ?? 'skip';
    const deskew = ocrFields.get('deskew') === 'true';
    const rotate = ocrFields.get('rotate') === 'true';
    // OCRmyPDF cannot deskew while preserving an existing page for redo OCR.
    if (
      (mode !== 'skip' && mode !== 'redo' && mode !== 'force') ||
      (mode === 'redo' && deskew)
    )
      throw new HeavyToolError('invalid-request');
    return { operation, language: 'eng', mode, deskew, rotate };
  }
  if (!preset || preset === 'eng') throw new HeavyToolError('invalid-request');
  return { operation: 'compress', preset };
}
