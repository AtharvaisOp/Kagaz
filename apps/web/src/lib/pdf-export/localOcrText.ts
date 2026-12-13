import {
  beginText,
  endText,
  popGraphicsState,
  pushGraphicsState,
  setCharacterSqueeze,
  setFontAndSize,
  setTextMatrix,
  setTextRenderingMode,
  showText,
  TextRenderingMode,
  type PDFFont,
  type PDFPage,
} from 'pdf-lib';
import type { OcrPageText } from '../../features/pdf-local-ocr/model/ocrText';

/** Standard Helvetica encodes WinAnsi only; other characters become '?'. */
function winAnsiSafe(text: string): string {
  return text.replace(/[^\x20-\x7e\xa0-\xff]/gu, '?');
}

/**
 * Adds browser-recognized words as an invisible text layer (render mode 3),
 * the same technique OCRmyPDF uses, so exported scans are searchable and
 * selectable in other viewers. Positions are in the source page's user space,
 * which page copying preserves; workspace rotation is applied afterwards via
 * /Rotate and does not affect them.
 */
export function drawInvisibleOcrText(
  page: PDFPage,
  text: OcrPageText,
  font: PDFFont,
): number {
  const fontKey = page.node.newFontDictionary('KagazOcr', font.ref);
  const operators = [pushGraphicsState(), beginText()];
  let drawn = 0;
  for (const line of text.lines)
    for (const word of line) {
      const value = winAnsiSafe(word.text);
      const [a, b, c, d, e, f] = word.transform;
      const size = Math.hypot(c, d);
      const natural = font.widthOfTextAtSize(value, size);
      if (!(size > 0) || !(natural > 0) || !value.trim()) continue;
      operators.push(
        setFontAndSize(fontKey, size),
        setTextRenderingMode(TextRenderingMode.Invisible),
        // Stretch the run so selection boxes match the scanned word width.
        setCharacterSqueeze(
          Math.max(1, Math.min(1000, (word.width / natural) * 100)),
        ),
        setTextMatrix(a / size, b / size, c / size, d / size, e, f),
        showText(font.encodeText(value)),
      );
      drawn += 1;
    }
  if (drawn === 0) return 0;
  operators.push(endText(), popGraphicsState());
  page.pushOperators(...operators);
  return drawn;
}
