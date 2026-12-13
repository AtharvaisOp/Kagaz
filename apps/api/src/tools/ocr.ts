import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { OcrMetadata, OcrOptions } from '@kagaz/shared-types';
import { checkAbort, HeavyToolError } from './errors.js';
import { runNative, type NativeRunner } from './nativeRunner.js';
import {
  pdfHeader,
  validateFlattenedPdf,
  validatePdf,
} from './pdfValidation.js';
import { MAX_OCR_INPUT_BYTES } from './upload.js';
import {
  readOcrRejection,
  reportOcrDiagnostic,
  type OcrDiagnosticSink,
  type OcrDiagnosticStage,
} from './ocrDiagnostics.js';

export const OCR_POLICY = {
  inputBytes: MAX_OCR_INPUT_BYTES,
  pages: 20,
  outputBytes: 40 * 1024 * 1024,
  timeoutMs: 240_000,
  requestTimeoutMs: 300_000,
  workspaceBytes: 192 * 1024 * 1024,
  limits: {
    addressSpace: 768 * 1024 * 1024,
    cpuSeconds: 240,
    fileBytes: 40 * 1024 * 1024,
  },
} as const;
export interface OcrEngineOptions {
  readonly ocrDiagnosticSink?: OcrDiagnosticSink;
  readonly ocrmypdf?: string;
  readonly python?: string;
  readonly qpdf?: string;
  readonly runner?: NativeRunner;
}
export const DEFAULT_OCR_OPTIONS: OcrOptions = {
  language: 'eng',
  mode: 'skip',
  deskew: false,
  rotate: false,
};

/** Fixed argument vectors only; no request value is passed through as text. */
export function ocrEngineArguments(selection: OcrOptions): string[] {
  if (selection.mode === 'redo' && selection.deskew)
    throw new HeavyToolError('invalid-request');
  return [
    selection.mode === 'force'
      ? '--force-ocr'
      : selection.mode === 'redo'
        ? '--redo-ocr'
        : '--skip-text',
    ...(selection.deskew ? ['--deskew'] : []),
    ...(selection.rotate
      ? ['--rotate-pages', '--rotate-pages-threshold', '6']
      : []),
  ];
}

function inspectorArguments(selection: OcrOptions): string[] {
  return [
    '--mode',
    selection.mode,
    ...(selection.deskew ? ['--deskew'] : []),
    ...(selection.rotate ? ['--rotate'] : []),
  ];
}

const inspector = fileURLToPath(
  new URL('../../native/inspect_ocr.py', import.meta.url),
);

function readInventory(text: string, pages: number) {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new HeavyToolError('ocr-failed');
  }
  if (
    typeof data !== 'object' ||
    data === null ||
    !('pages' in data) ||
    data.pages !== pages ||
    !('pagesOcred' in data) ||
    typeof data.pagesOcred !== 'number' ||
    !Number.isInteger(data.pagesOcred) ||
    data.pagesOcred < 0 ||
    data.pagesOcred > pages ||
    !('pagesSkipped' in data) ||
    data.pagesSkipped !== pages - data.pagesOcred
  )
    throw new HeavyToolError('ocr-failed');
  return { pagesOcred: data.pagesOcred, pagesSkipped: pages - data.pagesOcred };
}

export async function ocrPdf(
  input: string,
  output: string,
  signal: AbortSignal,
  options: OcrEngineOptions = {},
  selection: OcrOptions = DEFAULT_OCR_OPTIONS,
): Promise<{ path: string; metadata: OcrMetadata }> {
  // Reject impossible combinations before any native process starts.
  ocrEngineArguments(selection);
  let stage: OcrDiagnosticStage = 'input-validation';
  try {
    const runner = options.runner ?? runNative;
    const run = (executable: string, args: string[]) =>
      runner({
        executable,
        args,
        cwd: dirname(input),
        signal,
        timeoutMs: OCR_POLICY.timeoutMs,
        limits: OCR_POLICY.limits,
      });
    const qpdf = options.qpdf ?? 'qpdf';
    const originalBytes = await pdfHeader(input, OCR_POLICY.inputBytes);
    const pages = await validatePdf(input, signal, run, qpdf, OCR_POLICY.pages);
    await validateFlattenedPdf(input, run, qpdf);
    const inspect = async (paths: string[]) => {
      const result = await run(options.python ?? 'python3', [
        inspector,
        ...inspectorArguments(selection),
        ...paths,
      ]);
      if (result.exitCode === 2)
        throw new HeavyToolError(
          'unsupported-pdf',
          readOcrRejection(result.stdout),
        );
      if (result.exitCode !== 0) throw new HeavyToolError('ocr-failed');
      return readInventory(result.stdout, pages);
    };
    stage = 'source-inspection';
    const inventory = await inspect([input]);
    if (inventory.pagesOcred === 0) throw new HeavyToolError('no-ocr-needed');
    stage = 'engine';
    const engineArguments = ocrEngineArguments(selection);
    const result = await run(options.ocrmypdf ?? 'ocrmypdf', [
      '--language',
      'eng',
      ...engineArguments,
      '--output-type',
      'pdf',
      '--optimize',
      '0',
      '--pdf-renderer',
      'hocr',
      '--jobs',
      '1',
      '--tesseract-timeout',
      '60',
      '--max-image-mpixels',
      '16',
      '--fast-web-view',
      '0',
      '--quiet',
      input,
      output,
    ]);
    if (result.exitCode !== 0) throw new HeavyToolError('ocr-failed');
    let outputBytes: number;
    stage = 'output-validation';
    try {
      outputBytes = await pdfHeader(output, OCR_POLICY.outputBytes);
      if (
        (await validatePdf(output, signal, run, qpdf, OCR_POLICY.pages)) !==
        pages
      )
        throw new HeavyToolError('ocr-failed');
      await validateFlattenedPdf(output, run, qpdf);
      const verified = await inspect([input, output]);
      if (verified.pagesOcred !== inventory.pagesOcred)
        throw new HeavyToolError('ocr-failed');
    } catch (error) {
      if (
        error instanceof HeavyToolError &&
        (error.code === 'cancelled' || error.code === 'processing-timeout')
      )
        throw error;
      throw new HeavyToolError('ocr-failed');
    }
    checkAbort(signal);
    return {
      path: output,
      metadata: {
        originalBytes,
        outputBytes,
        pages,
        language: 'eng',
        mode: selection.mode,
        deskew: selection.deskew,
        rotate: selection.rotate,
        ...inventory,
      },
    };
  } catch (error) {
    const category =
      error instanceof HeavyToolError && error.rejectionCategory
        ? error.rejectionCategory
        : error instanceof HeavyToolError && error.code === 'no-ocr-needed'
          ? 'no-ocr-needed'
          : error instanceof HeavyToolError &&
              error.code === 'processing-timeout'
            ? 'timeout'
            : error instanceof HeavyToolError && error.code === 'cancelled'
              ? 'cancelled'
              : stage === 'output-validation'
                ? 'output-integrity'
                : stage === 'engine'
                  ? 'engine-failed'
                  : stage === 'input-validation'
                    ? 'invalid-input'
                    : 'processing-failed';
    reportOcrDiagnostic(
      { event: 'ocr.request.rejected', stage, category },
      options.ocrDiagnosticSink,
    );
    throw error;
  }
}
