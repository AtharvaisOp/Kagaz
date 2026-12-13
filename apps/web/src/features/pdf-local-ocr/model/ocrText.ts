import type { TextContent, TextItem } from 'pdfjs-dist/types/src/display/api';

/**
 * Browser-local OCR results, expressed in the source page's PDF user space so
 * they stay valid at every zoom level and workspace rotation.
 *
 * `transform` follows the PDF text-matrix convention used by pdf.js text
 * items: [a, b, c, d, e, f] where (a, b) is the baseline direction scaled by
 * the font size, (c, d) the up direction scaled by the font size and (e, f)
 * the baseline origin.
 */
export interface OcrWord {
  readonly text: string;
  readonly transform: readonly [number, number, number, number, number, number];
  /** Advance width along the baseline, in PDF user units. */
  readonly width: number;
}

export interface OcrPageText {
  readonly lines: readonly (readonly OcrWord[])[];
}

export interface PixelBox {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}

export interface RecognizedWord {
  readonly text: string;
  readonly bbox: PixelBox;
  readonly confidence: number;
}

/** Converts a point in rendered-viewport pixels to PDF user space. */
export type ToPdfPoint = (x: number, y: number) => readonly [number, number];

/** Words below this confidence are usually noise from photos or rules. */
export const MINIMUM_WORD_CONFIDENCE = 35;
const MAXIMUM_WORD_LENGTH = 200;

function point(convert: ToPdfPoint, x: number, y: number) {
  const [px, py] = convert(x, y);
  return { x: px, y: py };
}

/**
 * Builds positioned OCR words from recognized lines. A trailing space is kept
 * on every word except the last in its line, and that word's width reaches the
 * next word, so selection and copy read as continuous text.
 */
export function wordsToPageText(
  lines: readonly (readonly RecognizedWord[])[],
  toPdfPoint: ToPdfPoint,
): OcrPageText {
  const result: OcrWord[][] = [];
  for (const line of lines) {
    const kept = line.filter(
      (word) =>
        word.confidence >= MINIMUM_WORD_CONFIDENCE &&
        word.text.trim().length > 0 &&
        word.text.length <= MAXIMUM_WORD_LENGTH &&
        word.bbox.x1 > word.bbox.x0 &&
        word.bbox.y1 > word.bbox.y0,
    );
    const words: OcrWord[] = [];
    kept.forEach((word, index) => {
      const { x0, y0, x1, y1 } = word.bbox;
      const origin = point(toPdfPoint, x0, y1);
      const right = point(toPdfPoint, x1, y1);
      const top = point(toPdfPoint, x0, y0);
      const ux = right.x - origin.x,
        uy = right.y - origin.y,
        vx = top.x - origin.x,
        vy = top.y - origin.y;
      const length = Math.hypot(ux, uy),
        size = Math.hypot(vx, vy);
      if (!(length > 0 && size > 0) || !Number.isFinite(length + size)) return;
      const next = kept[index + 1];
      let width = length;
      if (next) {
        const nextOrigin = point(toPdfPoint, next.bbox.x0, next.bbox.y1);
        // Project the gap onto the baseline so skewed lines stay sane.
        const advance =
          ((nextOrigin.x - origin.x) * ux + (nextOrigin.y - origin.y) * uy) /
          length;
        if (advance > length && advance < length * 6) width = advance;
      }
      words.push({
        text: next ? `${word.text.trim()} ` : word.text.trim(),
        transform: [
          (ux / length) * size,
          (uy / length) * size,
          vx,
          vy,
          origin.x,
          origin.y,
        ],
        width,
      });
    });
    if (words.length > 0) result.push(words);
  }
  return { lines: result };
}

export const OCR_FONT_NAME = 'kagaz-local-ocr';

/** A pdf.js TextContent so the existing TextLayer handles selection. */
export function toTextContent(page: OcrPageText): TextContent {
  const items: TextItem[] = [];
  for (const line of page.lines)
    line.forEach((word, index) => {
      items.push({
        str: word.text,
        dir: 'ltr',
        transform: [...word.transform],
        width: word.width,
        height: Math.hypot(word.transform[2], word.transform[3]),
        fontName: OCR_FONT_NAME,
        hasEOL: index === line.length - 1,
      });
    });
  return {
    items,
    // Ascent 1 / descent 0 places each span exactly over the recognized box.
    styles: {
      [OCR_FONT_NAME]: {
        ascent: 1,
        descent: 0,
        vertical: false,
        fontFamily: 'sans-serif',
      },
    },
    lang: 'en',
  };
}

export function pageTextString(page: OcrPageText): string {
  return page.lines
    .map((line) => line.map((word) => word.text).join(''))
    .join('\n')
    .trim();
}
