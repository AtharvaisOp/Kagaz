import { sanitizePdfFileName } from '../../lib/pdf-export/fileNames';
import {
  parsePageRange,
  type PageRangeError,
} from '../pdf-workspace/model/rangeParser';

export type ImageFormat = 'jpeg' | 'png';
export type ImageDpi = 72 | 150 | 300;

export interface PdfToImagesOptions {
  readonly format: ImageFormat;
  readonly dpi: ImageDpi;
  /** 0–1, used for JPEG only. */
  readonly quality: number;
  /** One-based page expression; empty means every page. */
  readonly range: string;
}

/**
 * 16 MP keeps one RGBA canvas at 64 MiB, which every mainstream browser can
 * allocate, and a 16384 px side stays under Chrome's and Safari's limits.
 */
export const MAX_CANVAS_PIXELS = 16 * 1024 * 1024;
export const MAX_CANVAS_SIDE = 16384;

export interface RenderSize {
  readonly width: number;
  readonly height: number;
  /** PDF.js viewport scale (1 = 72 DPI). */
  readonly scale: number;
  readonly downscaled: boolean;
}

/** Canvas size for a page of `widthPt` × `heightPt` points at `dpi`. */
export function renderSize(
  widthPt: number,
  heightPt: number,
  dpi: number,
  maxPixels = MAX_CANVAS_PIXELS,
  maxSide = MAX_CANVAS_SIDE,
): RenderSize {
  if (!(widthPt > 0 && heightPt > 0 && dpi > 0))
    throw new RangeError('Page size and resolution must be positive.');
  let scale = dpi / 72;
  const fit = Math.min(
    1,
    Math.sqrt(maxPixels / (widthPt * scale * (heightPt * scale))),
    maxSide / (widthPt * scale),
    maxSide / (heightPt * scale),
  );
  const downscaled = fit < 1;
  scale *= fit;
  // Floor after scaling so rounding can never push the canvas over a cap.
  return {
    width: Math.max(1, Math.floor(widthPt * scale)),
    height: Math.max(1, Math.floor(heightPt * scale)),
    scale,
    downscaled,
  };
}

export function imageExtension(format: ImageFormat): 'jpg' | 'png' {
  return format === 'jpeg' ? 'jpg' : 'png';
}

/** `report` from `report-edited.pdf`, safe for use in a file name. */
export function imageBaseName(pdfFileName: string): string {
  return sanitizePdfFileName(pdfFileName, 'kagaz')
    .replace(/\.pdf$/i, '')
    .replace(/-edited$/i, '');
}

/** `<base>-p<NN>.<ext>`; the page number pads to the width of the page count. */
export function pageImageName(
  base: string,
  pageNumber: number,
  pageCount: number,
  format: ImageFormat,
): string {
  const width = Math.max(2, String(pageCount).length);
  return `${base}-p${String(pageNumber).padStart(width, '0')}.${imageExtension(format)}`;
}

export function archiveName(base: string): string {
  return `${base}-images.zip`;
}

export function describeRangeError(
  error: PageRangeError,
  pageCount: number | null,
): string {
  switch (error) {
    case 'empty':
      return 'Enter pages such as 1-3, 5.';
    case 'invalid-token':
      return 'Use page numbers and ranges separated by commas, such as 1-3, 5.';
    case 'invalid-page':
      return 'Page numbers start at 1.';
    case 'descending-range':
      return 'Write ranges from low to high, such as 2-4.';
    case 'out-of-bounds':
      return pageCount
        ? `This document has ${pageCount} ${pageCount === 1 ? 'page' : 'pages'}.`
        : 'That page is outside this document.';
    case 'invalid-page-count':
      return 'This document has no pages to convert.';
  }
}

/**
 * Checks a page expression before the document is prepared. Bounds are only
 * known after preparation, so an out-of-bounds page is accepted here and
 * reported once the page count is known.
 */
export function rangeSyntaxError(expression: string): string | null {
  if (expression.trim() === '') return null;
  const parsed = parsePageRange(expression, SYNTAX_CHECK_PAGES);
  if (parsed.ok || parsed.error === 'out-of-bounds') return null;
  return describeRangeError(parsed.error, null);
}

// Large enough for any real document, small enough to expand quickly.
const SYNTAX_CHECK_PAGES = 100_000;
