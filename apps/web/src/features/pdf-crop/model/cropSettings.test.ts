import { describe, expect, it } from 'vitest';
import type { PageGeometry } from '../../pdf-tools/model/visualPageBox';
import {
  cropRectForPage,
  toPoints,
  validateCropMargins,
  type CropSettings,
} from './cropSettings';

const page = (rotation: 0 | 90): PageGeometry => ({
  box: { x: 0, y: 0, width: 600, height: 800 },
  rotation,
  userUnit: 1,
});

const settings = (
  margins: CropSettings['margins'],
  unit: CropSettings['unit'] = 'pt',
): CropSettings => ({ unit, margins, scope: { kind: 'all' } });

describe('crop settings', () => {
  it('converts millimetres to points', () => {
    expect(toPoints(25.4, 'mm')).toBeCloseTo(72);
    expect(toPoints(10, 'pt')).toBe(10);
  });

  it('crops the displayed edges, including on rotated pages', () => {
    const margins = { top: 10, right: 20, bottom: 30, left: 40 };
    expect(cropRectForPage(page(0), settings(margins), 1)).toMatchObject({
      ok: true,
      box: { x: 40, y: 30, width: 540, height: 760 },
    });
    // At /Rotate 90 the displayed top is user-space left, displayed left is
    // user-space bottom.
    expect(cropRectForPage(page(90), settings(margins), 1)).toMatchObject({
      ok: true,
      box: { x: 10, y: 40, width: 560, height: 740 },
    });
  });

  it('rejects negative, empty and oversized crops', () => {
    expect(
      validateCropMargins(settings({ top: -1, right: 0, bottom: 0, left: 0 })),
    ).toMatch(/top margin/);
    expect(
      validateCropMargins(settings({ top: 0, right: 0, bottom: 0, left: 0 })),
    ).toMatch(/at least one margin/);
    const tooNarrow = cropRectForPage(
      page(0),
      settings({ top: 0, right: 290, bottom: 0, left: 290 }),
      4,
    );
    expect(tooNarrow.ok).toBe(false);
    if (!tooNarrow.ok)
      expect(tooNarrow.message).toMatch(/less than half an inch .* page 4/);
  });
});
