import { getDocument, Util } from 'pdfjs-dist/legacy/build/pdf.mjs';
import {
  PDFDocument,
  StandardFonts,
  concatTransformationMatrix,
  degrees,
} from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { applyPageNumbers } from './applyPageNumbers';
import {
  DEFAULT_PAGE_NUMBER_SETTINGS,
  isWinAnsiCharacter,
} from './pageNumberSettings';

async function fixture(): Promise<Uint8Array> {
  const document = await PDFDocument.create();
  document.addPage([612, 792]);
  document.addPage([612, 792]).setRotation(degrees(90));
  const cropped = document.addPage([612, 792]);
  cropped.setCropBox(100, 100, 300, 400);
  // Leaves a transform applied; stamps must still land correctly.
  document
    .addPage([612, 792])
    .pushOperators(concatTransformationMatrix(0.5, 0, 0, 0.5, 200, 200));
  return document.save();
}

interface PlacedText {
  readonly text: string;
  /** Viewport (displayed) coordinates, y down. */
  readonly x: number;
  readonly y: number;
  readonly upright: boolean;
  readonly width: number;
  readonly height: number;
}

async function placedTexts(bytes: Uint8Array): Promise<PlacedText[][]> {
  const task = getDocument({ data: bytes.slice() });
  const pdf = await task.promise;
  const pages: PlacedText[][] = [];
  for (let number = 1; number <= pdf.numPages; number += 1) {
    const page = await pdf.getPage(number);
    const viewport = page.getViewport({ scale: 1 });
    const content = await page.getTextContent();
    const items: PlacedText[] = [];
    for (const item of content.items) {
      if (!('str' in item) || !item.str.trim()) continue;
      // PDF.js types Util.transform loosely; it returns a 6-number matrix.
      const [a = 0, b = 0, , , e = 0, f = 0] = Util.transform(
        viewport.transform,
        item.transform,
      ) as number[];
      items.push({
        text: item.str,
        x: e,
        y: f,
        upright: a > 0 && Math.abs(b) < 1e-6,
        width: viewport.width,
        height: viewport.height,
      });
    }
    pages.push(items);
  }
  await task.destroy();
  return pages;
}

describe('applying page numbers', () => {
  it('stamps upright text at the displayed position on rotated and cropped pages', async () => {
    const result = await applyPageNumbers(await fixture(), {
      ...DEFAULT_PAGE_NUMBER_SETTINGS,
      position: { vertical: 'bottom', horizontal: 'right' },
      headerText: 'Confidential',
    });
    expect(result.stampedPages).toBe(4);
    const pages = await placedTexts(result.bytes);
    pages.forEach((items, index) => {
      const number = items.find((item) => item.text.startsWith('Page'));
      const header = items.find((item) => item.text === 'Confidential');
      expect(number?.text).toBe(`Page ${index + 1} of 4`);
      expect(number?.upright).toBe(true);
      expect(header?.upright).toBe(true);
      if (!number || !header) return;
      // Bottom-right of the displayed page; header near the displayed top.
      expect(number.x).toBeGreaterThan(number.width / 2);
      expect(number.x).toBeLessThan(number.width);
      expect(number.y).toBeGreaterThan(number.height - 40);
      expect(number.y).toBeLessThan(number.height);
      expect(header.y).toBeLessThan(50);
      expect(header.y).toBeGreaterThan(0);
    });
    // The rotated page displays landscape.
    expect(pages[1]?.[0]?.width).toBe(792);
    // The cropped page displays at its CropBox size.
    expect(pages[2]?.[0]?.width).toBe(300);
  });

  it('numbers only the chosen range with Bates labels', async () => {
    const result = await applyPageNumbers(await fixture(), {
      ...DEFAULT_PAGE_NUMBER_SETTINGS,
      numbering: { kind: 'bates', prefix: 'KZ', digits: 4, start: 7 },
      scope: { kind: 'range', expression: '2-3' },
    });
    const pages = await placedTexts(result.bytes);
    expect(pages.map((items) => items.map((item) => item.text))).toEqual([
      [],
      ['KZ0007'],
      ['KZ0008'],
      [],
    ]);
  });

  it('refuses text that does not fit and unsupported characters', async () => {
    await expect(
      applyPageNumbers(await fixture(), {
        ...DEFAULT_PAGE_NUMBER_SETTINGS,
        headerText: 'W'.repeat(190),
        fontSize: 20,
      }),
    ).rejects.toThrow(/does not fit on page 1/);
    await expect(
      applyPageNumbers(await fixture(), {
        ...DEFAULT_PAGE_NUMBER_SETTINGS,
        headerText: '日本',
      }),
    ).rejects.toThrow(/Helvetica/);
  });

  it('agrees with pdf-lib about which characters Helvetica can encode', async () => {
    const document = await PDFDocument.create();
    const font = await document.embedFont(StandardFonts.Helvetica);
    for (let code = 0x20; code <= 0x2122; code += 1) {
      const character = String.fromCodePoint(code);
      let encodable = true;
      try {
        font.encodeText(character);
      } catch {
        encodable = false;
      }
      expect([character, isWinAnsiCharacter(character)]).toEqual([
        character,
        encodable,
      ]);
    }
  });
});
