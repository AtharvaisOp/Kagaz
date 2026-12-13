import {
  PDFDocument,
  StandardFonts,
  degrees,
  rgb,
  type PDFFont,
} from 'pdf-lib';
import { readPageGeometry } from '../../pdf-tools/model/pdfPageBoxes';
import {
  PageToolError,
  resolvePageScope,
} from '../../pdf-tools/model/pageScope';
import {
  uprightTextRotation,
  visualSize,
  visualToUser,
  type PageGeometry,
} from '../../pdf-tools/model/visualPageBox';
import {
  stampTexts,
  validatePageNumberSettings,
  type HorizontalSlot,
  type PageNumberSettings,
  type VerticalSlot,
} from './pageNumberSettings';

export interface PageNumberResult {
  readonly bytes: Uint8Array;
  readonly stampedPages: number;
}

function drawStamp(
  page: ReturnType<PDFDocument['getPage']>,
  geometry: PageGeometry,
  font: PDFFont,
  text: string,
  vertical: VerticalSlot,
  horizontal: HorizontalSlot,
  settings: PageNumberSettings,
  pageNumber: number,
) {
  if (!text) return;
  // Sizes are physical points; /UserUnit scales user space, so divide.
  const size = settings.fontSize / geometry.userUnit;
  const margin = settings.margin / geometry.userUnit;
  const width = font.widthOfTextAtSize(text, size);
  const ascent = font.heightAtSize(size, { descender: false });
  const descent = font.heightAtSize(size) - ascent;
  const visual = visualSize(geometry);
  if (width > visual.width - 2 * margin || ascent + descent > visual.height / 2)
    throw new PageToolError(
      `“${text}” does not fit on page ${pageNumber}. Use a smaller font size, margin or shorter text.`,
    );
  const vx =
    horizontal === 'left'
      ? margin
      : horizontal === 'right'
        ? visual.width - margin - width
        : (visual.width - width) / 2;
  const vy =
    vertical === 'top' ? visual.height - margin - ascent : margin + descent;
  const origin = visualToUser(geometry, { x: vx, y: vy });
  page.drawText(text, {
    x: origin.x,
    y: origin.y,
    size,
    font,
    color: rgb(0, 0, 0),
    rotate: degrees(uprightTextRotation(geometry)),
  });
}

/** Stamp page numbers, Bates labels, headers and footers onto a PDF. */
export async function applyPageNumbers(
  bytes: Uint8Array,
  settings: PageNumberSettings,
  signal?: AbortSignal,
): Promise<PageNumberResult> {
  const invalid = validatePageNumberSettings(settings);
  if (invalid) throw new PageToolError(invalid);
  // Loading normalizes each page: pdf-lib wraps existing content in q/Q, so
  // a stream that leaves a transform applied cannot move the stamps.
  const document = await PDFDocument.load(bytes, { updateMetadata: false });
  signal?.throwIfAborted();
  const scope = resolvePageScope(settings.scope, document.getPageCount());
  if (!scope.ok) throw new PageToolError(scope.message);
  const font = await document.embedFont(StandardFonts.Helvetica);
  const count = scope.indexes.length;
  scope.indexes.forEach((index, ordinal) => {
    signal?.throwIfAborted();
    const page = document.getPage(index);
    const geometry = readPageGeometry(page);
    const texts = stampTexts(settings, ordinal, count);
    const pageNumber = index + 1;
    drawStamp(
      page,
      geometry,
      font,
      texts.header,
      'top',
      'center',
      settings,
      pageNumber,
    );
    drawStamp(
      page,
      geometry,
      font,
      texts.footer,
      'bottom',
      'center',
      settings,
      pageNumber,
    );
    drawStamp(
      page,
      geometry,
      font,
      texts.number,
      settings.position.vertical,
      settings.position.horizontal,
      settings,
      pageNumber,
    );
  });
  signal?.throwIfAborted();
  return { bytes: await document.save(), stampedPages: count };
}

/** Page count, for the dialog's range hint. */
export async function inspectPageCount(bytes: Uint8Array): Promise<number> {
  const document = await PDFDocument.load(bytes, { updateMetadata: false });
  return document.getPageCount();
}
