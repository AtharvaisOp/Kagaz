import { PDFDocument } from 'pdf-lib';
import { readPageGeometry } from '../../pdf-tools/model/pdfPageBoxes';
import {
  PageToolError,
  resolvePageScope,
} from '../../pdf-tools/model/pageScope';
import type { PageGeometry } from '../../pdf-tools/model/visualPageBox';
import { cropRectForPage, type CropSettings } from './cropSettings';

export interface CropResult {
  readonly bytes: Uint8Array;
  readonly croppedPages: number;
}

/**
 * Sets each targeted page's CropBox (and TrimBox, which must sit inside it)
 * to the visible box minus the margins. The MediaBox and page content are
 * left untouched, so the crop is reversible by editing the boxes again.
 */
export async function applyCrop(
  bytes: Uint8Array,
  settings: CropSettings,
  signal?: AbortSignal,
): Promise<CropResult> {
  const document = await PDFDocument.load(bytes, { updateMetadata: false });
  signal?.throwIfAborted();
  const scope = resolvePageScope(settings.scope, document.getPageCount());
  if (!scope.ok) throw new PageToolError(scope.message);
  for (const index of scope.indexes) {
    signal?.throwIfAborted();
    const page = document.getPage(index);
    const crop = cropRectForPage(readPageGeometry(page), settings, index + 1);
    if (!crop.ok) throw new PageToolError(crop.message);
    const { x, y, width, height } = crop.box;
    page.setCropBox(x, y, width, height);
    page.setTrimBox(x, y, width, height);
  }
  signal?.throwIfAborted();
  return { bytes: await document.save(), croppedPages: scope.indexes.length };
}

/** Visible geometry of every page, for range checks and the preview. */
export async function inspectCropPages(
  bytes: Uint8Array,
): Promise<readonly PageGeometry[]> {
  const document = await PDFDocument.load(bytes, { updateMetadata: false });
  return document.getPages().map(readPageGeometry);
}
