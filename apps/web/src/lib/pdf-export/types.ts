import type { OcrPageText } from '../../features/pdf-local-ocr/model/ocrText';
import type {
  SourceDocumentId,
  WorkspacePage,
} from '../../features/pdf-workspace/model/types';
import type { PdfAnnotation } from '../../features/pdf-annotations/model/types';
import type { AnnotationImageExportSource } from './annotations/exportContracts';
import type { FormExportSnapshot } from './forms/types';
import type { RedactionRegion } from '../../features/pdf-redactions/model/types';
import type { WatermarkConfig } from '../../features/pdf-watermarks/model/types';
import type { FontAssetSnapshot } from '../fonts/fontAssets';

export interface ExportSource {
  readonly id: SourceDocumentId;
  readonly file: File;
  readonly fileName: string;
}

export interface ExportWorkspaceRequest {
  readonly pages: readonly WorkspacePage[];
  readonly sources: ReadonlyMap<SourceDocumentId, ExportSource>;
  /** Immutable page-local annotation snapshot captured at export start. */
  readonly annotationsByPage: ReadonlyMap<string, readonly PdfAnnotation[]>;
  /** Immutable image bytes required by the page-local annotation snapshot. */
  readonly imageAssets: ReadonlyMap<string, AnnotationImageExportSource>;
  /** Immutable, serializable form metadata and committed values. */
  readonly forms: FormExportSnapshot;
  /** Pending proposals are finalized destructively, outside annotation flattening. */
  readonly redactionsByPage?: ReadonlyMap<string, readonly RedactionRegion[]>;
  /** Committed watermark, independently snapshotted before asynchronous work. */
  readonly watermark?: WatermarkConfig | null;
  /** Export-owned copies of the trusted bundled document-content font bytes. */
  readonly fontAssets?: FontAssetSnapshot;
  /**
   * Browser-local OCR words by workspace page id, added as invisible text.
   * Never supplied for pages with redactions, which export as images.
   */
  readonly localOcrTextByPage?: ReadonlyMap<string, OcrPageText>;
}

export type ExportProgress =
  | {
      readonly phase: 'preparing';
      readonly current: number;
      readonly total: number;
    }
  | {
      readonly phase: 'loading';
      readonly current: number;
      readonly total: number;
      readonly fileName: string;
    }
  | {
      readonly phase: 'building';
      readonly current: number;
      readonly total: number;
    }
  | {
      readonly phase: 'saving';
      readonly current: number;
      readonly total: number;
    };

export type PdfExportErrorCode =
  | 'export-blocked'
  | 'aborted'
  | 'missing-source'
  | 'source-read-failed'
  | 'source-pdf-invalid'
  | 'page-copy-failed'
  | 'redaction-invalid'
  | 'redaction-too-large'
  | 'redaction-render-failed'
  | 'redaction-unsafe-retention'
  | 'watermark-invalid'
  | 'watermark-unsupported-text'
  | 'watermark-image-invalid'
  | 'watermark-missing-image'
  | 'watermark-render-failed'
  | 'save-failed';

export class PdfExportError extends Error {
  readonly code: PdfExportErrorCode;
  readonly fileName: string | null;

  constructor(
    code: PdfExportErrorCode,
    message: string,
    fileName: string | null = null,
  ) {
    super(message);
    this.name = 'PdfExportError';
    this.code = code;
    this.fileName = fileName;
  }
}
