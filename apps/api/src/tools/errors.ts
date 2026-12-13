import type {
  HeavyToolErrorCode,
  HeavyToolErrorResponse,
  PdfRejectionReason,
} from '@kagaz/shared-types';
import type { OcrRejectionCategory } from './ocrDiagnostics.js';

const publicRejectionReasons: readonly PdfRejectionReason[] = [
  'encrypted',
  'page-limit',
  'interactive-forms',
  'unsafe-structure',
  'annotations',
  'page-dimensions',
  'image-budget',
  'raster-budget',
  'resource-budget',
  'unreadable-pdf',
  'text-inventory',
  'inspection-rejected',
];

const messages: Record<HeavyToolErrorCode, string> = {
  'invalid-request': 'Send exactly one file and supported tool options.',
  'invalid-pdf': 'This PDF is empty, damaged, or cannot be safely read.',
  'file-too-large':
    'This file exceeds the tool limit: 20 MiB for compression, protection and unlocking, or 10 MiB for OCR and Office conversion.',
  'unsupported-pdf':
    'This PDF is encrypted, contains unsafe or interactive structures, or exceeds this tool’s page or image limits.',
  'processing-timeout':
    'Processing took too long. Try a smaller document or try again.',
  'server-busy': 'The server is busy. Please try again in a moment.',
  'processing-failed':
    'The server could not safely process this file. Your workspace is intact.',
  'unsupported-language':
    'Only English OCR is supported. Select English and retry.',
  'no-ocr-needed':
    'All pages were skipped because existing text was detected or pages were blank. Mixed text-and-image pages are also skipped; this does not establish that visible characters are editable.',
  'ocr-failed':
    'The server could not validate a searchable PDF. Try a clearer scan or fewer pages. Your workspace is intact.',
  'unsupported-format':
    'Choose a DOCX, PPTX or XLSX document. Legacy and macro-enabled Office files are unsupported.',
  'unsafe-document':
    'This document is damaged, exceeds archive limits, or contains unsupported active content or external resources.',
  'conversion-failed':
    'The server could not safely convert this document. Try a simpler document. Your workspace is intact.',
  'invalid-password':
    'Passwords must be 1–127 bytes of text without control characters, and the owner password must differ from the open password.',
  'wrong-password': 'The password is incorrect for this PDF.',
  'not-encrypted': 'This PDF is not password-protected.',
  cancelled: 'Processing was cancelled.',
};

export class HeavyToolError extends Error {
  constructor(
    readonly code: HeavyToolErrorCode,
    readonly rejectionCategory?: OcrRejectionCategory,
  ) {
    super(messages[code]);
    this.name = 'HeavyToolError';
  }

  get status(): number {
    switch (this.code) {
      case 'file-too-large':
        return 413;
      case 'unsupported-pdf':
      case 'unsupported-language':
      case 'no-ocr-needed':
      case 'unsupported-format':
      case 'unsafe-document':
      case 'wrong-password':
      case 'not-encrypted':
        return 422;
      case 'server-busy':
        return 503;
      case 'processing-timeout':
        return 504;
      case 'processing-failed':
      case 'ocr-failed':
      case 'conversion-failed':
        return 500;
      case 'cancelled':
        return 499;
      default:
        return 400;
    }
  }

  get response(): HeavyToolErrorResponse {
    const reason =
      this.code === 'unsupported-pdf'
        ? publicRejectionReasons.find(
            (value) => value === this.rejectionCategory,
          )
        : undefined;
    return {
      error: {
        code: this.code,
        message: this.message,
        ...(reason ? { reason } : {}),
      },
    };
  }
}

export function checkAbort(signal: AbortSignal): void {
  if (signal.aborted) {
    throw signal.reason instanceof HeavyToolError
      ? signal.reason
      : new HeavyToolError('cancelled');
  }
}
