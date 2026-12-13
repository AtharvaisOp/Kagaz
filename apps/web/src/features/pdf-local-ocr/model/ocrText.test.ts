import { describe, expect, it } from 'vitest';
import {
  pageTextString,
  toTextContent,
  wordsToPageText,
  type RecognizedWord,
} from './ocrText';

// A 1:1 viewport on a 600pt-tall page: pixel y grows downward, PDF y upward.
const upright = (x: number, y: number) => [x, 600 - y] as const;
// Same page shown rotated 90° clockwise (pixel x runs down the PDF page).
const rotated90 = (x: number, y: number) => [y, x] as const;

const word = (
  text: string,
  x0: number,
  x1: number,
  confidence = 90,
): RecognizedWord => ({
  text,
  bbox: { x0, y0: 100, x1, y1: 120 },
  confidence,
});

describe('browser OCR text geometry', () => {
  it('positions words at the baseline in PDF space and joins a line', () => {
    const page = wordsToPageText(
      [[word('Hello', 10, 60), word('world', 70, 120)]],
      upright,
    );
    const [first, second] = page.lines[0]!;
    expect(first!.text).toBe('Hello ');
    expect(first!.transform).toEqual([20, 0, 0, 20, 10, 480]);
    // The first word's advance reaches the next word for continuous selection.
    expect(first!.width).toBe(60);
    expect(second!.text).toBe('world');
    expect(second!.width).toBe(50);
    expect(pageTextString(page)).toBe('Hello world');
  });

  it('drops low-confidence, empty and degenerate words', () => {
    const page = wordsToPageText(
      [
        [
          word('noise', 0, 10, 5),
          word('  ', 20, 30),
          word('flat', 40, 40),
          word('kept', 50, 80),
        ],
      ],
      upright,
    );
    expect(page.lines).toHaveLength(1);
    expect(page.lines[0]!.map((w) => w.text)).toEqual(['kept']);
  });

  it('keeps the baseline direction for rotated renders', () => {
    const page = wordsToPageText([[word('Turn', 10, 60)]], rotated90);
    const [a, b, c, d, e, f] = page.lines[0]![0]!.transform;
    expect([a, b]).toEqual([0, 20]);
    expect([c, d]).toEqual([-20, 0]);
    expect([e, f]).toEqual([120, 10]);
  });

  it('becomes a pdf.js TextContent with one style and line ends', () => {
    const content = toTextContent(
      wordsToPageText(
        [[word('One', 10, 40), word('two', 50, 80)], [word('Three', 10, 60)]],
        upright,
      ),
    );
    expect(content.items).toHaveLength(3);
    expect(
      content.items.map((item) => ('hasEOL' in item ? item.hasEOL : null)),
    ).toEqual([false, true, true]);
    expect(Object.values(content.styles)).toEqual([
      expect.objectContaining({ ascent: 1, descent: 0, vertical: false }),
    ]);
  });
});
