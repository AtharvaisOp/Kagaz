import { describe, expect, it } from 'vitest';
import {
  MAX_CANVAS_PIXELS,
  MAX_CANVAS_SIDE,
  archiveName,
  describeRangeError,
  imageBaseName,
  pageImageName,
  rangeSyntaxError,
  renderSize,
} from './imagePlan';

describe('renderSize', () => {
  it('scales points to pixels at the requested DPI', () => {
    expect(renderSize(612, 792, 72)).toEqual({
      width: 612,
      height: 792,
      scale: 1,
      downscaled: false,
    });
    const a4 = renderSize(595.28, 841.89, 300);
    expect(a4.width).toBe(2480);
    expect(a4.height).toBe(3507);
    expect(a4.downscaled).toBe(false);
  });

  it('downscales pages that would exceed the pixel budget', () => {
    // A0 at 300 DPI is about 140 MP.
    const size = renderSize(2384, 3370, 300);
    expect(size.downscaled).toBe(true);
    expect(size.width * size.height).toBeLessThanOrEqual(MAX_CANVAS_PIXELS);
    expect(size.width / size.height).toBeCloseTo(2384 / 3370, 2);
  });

  it('keeps very long pages under the side limit', () => {
    const size = renderSize(100, 14400, 300);
    expect(size.downscaled).toBe(true);
    expect(size.height).toBeLessThanOrEqual(MAX_CANVAS_SIDE);
    expect(size.width).toBeGreaterThanOrEqual(1);
  });

  it('rejects empty pages', () => {
    expect(() => renderSize(0, 10, 72)).toThrow(RangeError);
  });
});

describe('image names', () => {
  it('derives a safe base name from the prepared PDF', () => {
    expect(imageBaseName('report-edited.pdf')).toBe('report');
    expect(imageBaseName('kagaz-merged.pdf')).toBe('kagaz-merged');
    expect(imageBaseName('a/b:c.pdf')).toBe('a-b-c');
  });

  it('pads page numbers to two digits or the page-count width', () => {
    expect(pageImageName('report', 3, 9, 'jpeg')).toBe('report-p03.jpg');
    expect(pageImageName('report', 12, 120, 'png')).toBe('report-p012.png');
    expect(archiveName('report')).toBe('report-images.zip');
  });
});

describe('page ranges', () => {
  it('accepts empty input and syntax that only fails on bounds', () => {
    expect(rangeSyntaxError('')).toBeNull();
    expect(rangeSyntaxError('1-3, 5')).toBeNull();
    expect(rangeSyntaxError('999999')).toBeNull();
  });

  it('explains malformed input', () => {
    expect(rangeSyntaxError('3-1')).toMatch(/low to high/);
    expect(rangeSyntaxError('0')).toMatch(/start at 1/);
    expect(rangeSyntaxError('a')).toMatch(/separated by commas/);
    expect(describeRangeError('out-of-bounds', 3)).toBe(
      'This document has 3 pages.',
    );
  });
});
