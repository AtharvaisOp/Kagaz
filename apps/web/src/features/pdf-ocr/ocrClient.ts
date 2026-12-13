import type {
  OcrMetadata,
  OcrMode,
  OcrOptions,
  PdfRejectionReason,
} from '@kagaz/shared-types';
import {
  AnnotationTransferError,
  detachAnnotations,
  reattachAnnotations,
} from './annotationTransfer';
import {
  HeavyPdfError,
  uploadHeavyPdf,
} from '../pdf-heavy-tools/uploadHeavyPdf';

export const OCR_ERRORS: Readonly<Record<string, string>> = {
  'invalid-request': 'The server could not read the OCR request. Please retry.',
  'invalid-pdf': 'The generated PDF could not be safely read by the server.',
  'file-too-large':
    'OCR supports PDFs up to 10 MiB. Extract fewer pages and try again.',
  'unsupported-pdf':
    'OCR cannot safely accept this PDF. Limits are 20 pages, 14 inches per side, 400 DPI and 16 megapixels per image. Encryption, interactive forms, digital-signature structures, active content (including external hyperlink actions) and unflattened source annotations can also block processing. Your workspace is unchanged; no automatic conversion was performed.',
  'processing-timeout':
    'OCR took too long. Extract fewer pages or use a clearer scan and retry.',
  'server-busy': 'The server is busy. Please try again in a moment.',
  'processing-failed': 'The OCR server is unavailable. Please retry.',
  'unsupported-language': 'Only English OCR is supported.',
  'invalid-options':
    'Deskew is not available with Redo OCR. Choose Skip or Force OCR to straighten pages.',
  'no-ocr-needed':
    'OCR found no page to recognize: every page already has text or is blank. For pages that mix digital text with scanned regions, choose “Redo OCR”. To replace all text with fresh recognition, choose “Force OCR”.',
  'ocr-failed':
    'The server could not validate searchable text. Try a clearer scan or fewer pages. Your workspace is intact.',
  cancelled: 'OCR was cancelled.',
};

const OCR_REJECTION_MESSAGES: Readonly<Record<PdfRejectionReason, string>> = {
  encrypted:
    'This PDF has password protection or encryption. Open an unencrypted copy you are allowed to use, then try OCR again. Your workspace is unchanged.',
  'page-limit':
    'This PDF exceeds the OCR limit of 20 pages. Extract a smaller page range and try again.',
  'interactive-forms':
    'This PDF still contains an interactive form. OCR requires a copy with form values flattened into the pages. Your workspace is unchanged.',
  'unsafe-structure':
    'This PDF contains a structure OCR does not support, such as external links, actions, attachments or digital signatures. Export a copy without those features from the source application. Kagaz has not removed them.',
  annotations:
    'This PDF contains annotation structures OCR could not process. Kagaz normally restores annotations locally after OCR; export a fresh copy from the source application and try again. Your workspace is unchanged.',
  'page-dimensions':
    'At least one PDF page exceeds the OCR limit of 14 inches per side. Export that page at a smaller physical size and try again.',
  'image-budget':
    'An image in this PDF exceeds the OCR limit of 16 megapixels. Export a lower-resolution scan and try again.',
  'raster-budget':
    'A page exceeds the OCR rendering limit of 400 DPI or 16 megapixels. Export a lower-resolution scan and try again.',
  'resource-budget':
    'This PDF contains graphics too complex for the OCR processing limit. Extract fewer pages or export a simpler copy from the source application.',
  'unreadable-pdf':
    'OCR could not read this PDF reliably. Export a new PDF from the source application and try again. Your workspace is unchanged.',
  'text-inventory':
    'OCR could not verify the PDF’s text inventory. Export a new PDF from the source application and try again. Your workspace is unchanged.',
  'inspection-rejected': OCR_ERRORS['unsupported-pdf']!,
};
const OCR_MODES: readonly OcrMode[] = ['skip', 'redo', 'force'];

export function readOcrMetadata(
  headers: Headers,
  originalBytes: number,
  actualBytes: number,
  options: OcrOptions,
): OcrMetadata {
  const number = (name: string) => {
    const value = headers.get(name);
    return value === null ? NaN : Number(value);
  };
  const outputBytes = number('X-Kagaz-Output-Bytes'),
    pages = number('X-Kagaz-Pages'),
    pagesOcred = number('X-Kagaz-Pages-Ocred'),
    pagesSkipped = number('X-Kagaz-Pages-Skipped');
  // Older servers omit option headers; they only ever ran the default skip mode.
  const mode = headers.get('X-Kagaz-Ocr-Mode') ?? 'skip';
  const flag = (name: string) => (headers.get(name) ?? 'false') === 'true';
  if (
    number('X-Kagaz-Original-Bytes') !== originalBytes ||
    !Number.isInteger(outputBytes) ||
    outputBytes < 8 ||
    outputBytes > 40 * 1024 * 1024 ||
    outputBytes !== actualBytes ||
    headers.get('X-Kagaz-Ocr-Language') !== 'eng' ||
    !OCR_MODES.includes(mode as OcrMode) ||
    mode !== options.mode ||
    flag('X-Kagaz-Ocr-Deskew') !== options.deskew ||
    flag('X-Kagaz-Ocr-Rotate') !== options.rotate ||
    !Number.isInteger(pages) ||
    pages < 1 ||
    pages > 20 ||
    !Number.isInteger(pagesOcred) ||
    pagesOcred < 1 ||
    pagesOcred > pages ||
    !Number.isInteger(pagesSkipped) ||
    pagesSkipped < 0 ||
    pagesOcred + pagesSkipped !== pages
  )
    throw new HeavyPdfError(
      'The server returned an incomplete OCR result. Please retry.',
    );
  return {
    originalBytes,
    outputBytes,
    pages,
    language: 'eng',
    mode: options.mode,
    deskew: options.deskew,
    rotate: options.rotate,
    pagesOcred,
    pagesSkipped,
  };
}

export interface OcrResultMetadata extends OcrMetadata {
  /** Source annotations restored locally onto the OCR result. */
  readonly annotationsRestored: number;
}

export async function uploadOcr(
  bytes: Uint8Array,
  options: OcrOptions,
  signal: AbortSignal,
  onProcessing: () => void,
  apiUrl = import.meta.env.VITE_API_URL ?? '',
): Promise<{ bytes: Uint8Array; metadata: OcrResultMetadata }> {
  if (options.mode === 'redo' && options.deskew)
    throw new HeavyPdfError(OCR_ERRORS['invalid-options']);
  const bounded = AbortSignal.any([signal, AbortSignal.timeout(330_000)]);
  try {
    // Annotations and page actions stay on the device; see annotationTransfer.
    // Unparseable bytes are uploaded unchanged; the server validates them anyway.
    const detached = await detachAnnotations(bytes).catch(() => ({
      uploadBytes: bytes,
      annotationCount: 0,
      detached: false,
    }));
    bounded.throwIfAborted();
    const uploadBytes = detached.uploadBytes;
    const result = await uploadHeavyPdf({
      bytes: uploadBytes,
      signal: bounded,
      onProcessing,
      apiUrl,
      operation: 'ocr',
      field: 'language',
      value: 'eng',
      extraFields:
        options.mode === 'skip' && !options.deskew && !options.rotate
          ? {}
          : {
              mode: options.mode,
              deskew: String(options.deskew),
              rotate: String(options.rotate),
            },
      maximumInput: 10 * 1024 * 1024,
      sizeHeader: 'X-Kagaz-Output-Bytes',
      errors: OCR_ERRORS,
      errorReasons: { 'unsupported-pdf': OCR_REJECTION_MESSAGES },
      validate: (headers, size) =>
        readOcrMetadata(headers, uploadBytes.byteLength, size, options),
    });
    if (!detached.detached)
      return {
        bytes: result.bytes,
        metadata: { ...result.metadata, annotationsRestored: 0 },
      };
    bounded.throwIfAborted();
    let restored: Uint8Array;
    try {
      restored = await reattachAnnotations(bytes, result.bytes);
    } catch (error) {
      throw new HeavyPdfError(
        error instanceof AnnotationTransferError
          ? error.message
          : 'Kagaz could not restore annotations on the OCR result. Your workspace is intact.',
      );
    }
    return {
      bytes: restored,
      metadata: {
        ...result.metadata,
        originalBytes: bytes.byteLength,
        outputBytes: restored.byteLength,
        annotationsRestored: detached.annotationCount,
      },
    };
  } catch (error) {
    if (bounded.aborted && !signal.aborted)
      throw new HeavyPdfError(OCR_ERRORS['processing-timeout']);
    throw error;
  }
}
