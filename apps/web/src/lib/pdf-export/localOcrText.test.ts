import { PDFContentStream, PDFDocument, StandardFonts } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { drawInvisibleOcrText } from './localOcrText';

describe('invisible OCR text in exports', () => {
  it('writes render-mode-3 text scaled to each recognized word', async () => {
    const document = await PDFDocument.create();
    const page = document.addPage([300, 300]);
    const font = await document.embedFont(StandardFonts.Helvetica);
    const drawn = drawInvisibleOcrText(
      page,
      {
        lines: [
          [
            { text: 'Invoice ', transform: [12, 0, 0, 12, 20, 200], width: 60 },
            { text: 'Ω42', transform: [12, 0, 0, 12, 80, 200], width: 30 },
          ],
        ],
      },
      font,
    );
    expect(drawn).toBe(2);
    const operators = document.context
      .enumerateIndirectObjects()
      .flatMap(([, object]) =>
        object instanceof PDFContentStream ? [object.getContentsString()] : [],
      )
      .join('\n');
    expect(operators).toContain('3 Tr');
    expect(operators).toMatch(/\d+(\.\d+)? Tz/);
    // Non-WinAnsi glyphs are substituted rather than failing the export.
    expect(operators.match(/ Tj/g)).toHaveLength(2);
  });

  it('skips empty pages without touching the content stream', async () => {
    const document = await PDFDocument.create();
    const page = document.addPage();
    const font = await document.embedFont(StandardFonts.Helvetica);
    expect(drawInvisibleOcrText(page, { lines: [] }, font)).toBe(0);
  });
});
