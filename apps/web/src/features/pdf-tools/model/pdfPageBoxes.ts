import { PDFName, PDFNumber, type PDFPage } from 'pdf-lib';
import { PageToolError } from './pageScope';
import { normalizeQuarterTurn, type PageGeometry } from './visualPageBox';

/** Visible box (CropBox ∩ MediaBox), /Rotate and /UserUnit of one page. */
export function readPageGeometry(page: PDFPage): PageGeometry {
  const media = page.getMediaBox();
  const crop = page.getCropBox();
  const x = Math.max(media.x, crop.x);
  const y = Math.max(media.y, crop.y);
  const right = Math.min(media.x + media.width, crop.x + crop.width);
  const top = Math.min(media.y + media.height, crop.y + crop.height);
  if (![x, y, right, top].every(Number.isFinite) || right <= x || top <= y)
    throw new PageToolError('A page has invalid visible bounds.');
  const userUnit =
    page.node.lookupMaybe(PDFName.of('UserUnit'), PDFNumber)?.asNumber() ?? 1;
  return {
    box: { x, y, width: right - x, height: top - y },
    rotation: normalizeQuarterTurn(page.getRotation().angle),
    userUnit: Number.isFinite(userUnit) && userUnit > 0 ? userUnit : 1,
  };
}
