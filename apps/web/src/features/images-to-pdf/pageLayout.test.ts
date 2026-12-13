import { describe, expect, it } from 'vitest';
import {
  MAX_PAGE_POINTS,
  orientationMatrix,
  orientationSwapsAxes,
  placeImage,
  type PdfMatrix,
} from './pageLayout';

const apply = (m: PdfMatrix, u: number, v: number) =>
  [m[0] * u + m[2] * v + m[4], m[1] * u + m[3] * v + m[5]].map((value) =>
    Math.round(value),
  );

describe('placeImage', () => {
  it('sizes fit-to-image pages at 96 DPI plus margins', () => {
    expect(
      placeImage(800, 600, {
        pageSize: 'fit',
        orientation: 'auto',
        margin: 'small',
      }),
    ).toEqual({
      pageWidth: 636,
      pageHeight: 486,
      x: 18,
      y: 18,
      width: 600,
      height: 450,
    });
  });

  it('caps fit-to-image pages at the PDF maximum', () => {
    const placement = placeImage(40000, 1000, {
      pageSize: 'fit',
      orientation: 'auto',
      margin: 'none',
    });
    expect(placement.pageWidth).toBeCloseTo(MAX_PAGE_POINTS);
    expect(placement.height).toBeCloseTo(360);
  });

  it('turns A4 for wide images in auto and centres the shrunk image', () => {
    const placement = placeImage(4000, 3000, {
      pageSize: 'a4',
      orientation: 'auto',
      margin: 'large',
    });
    expect(placement.pageWidth).toBeCloseTo(841.89);
    expect(placement.pageHeight).toBeCloseTo(595.28);
    expect(placement.height).toBeCloseTo(595.28 - 72);
    expect(placement.x).toBeCloseTo((841.89 - placement.width) / 2);
    expect(placement.y).toBeCloseTo(36);
  });

  it('honours a forced orientation and never enlarges small images', () => {
    const placement = placeImage(200, 100, {
      pageSize: 'letter',
      orientation: 'portrait',
      margin: 'none',
    });
    expect([placement.pageWidth, placement.pageHeight]).toEqual([612, 792]);
    expect([placement.width, placement.height]).toEqual([150, 75]);
  });
});

describe('orientationMatrix', () => {
  const box = { x: 10, y: 20, width: 100, height: 50 };
  // The stored image's top-left pixel is the unit square's (0, 1) corner.
  const storedTopLeft = (orientation: number) =>
    apply(orientationMatrix(orientation, box), 0, 1);

  it('lands the stored top-left corner where each EXIF orientation puts it', () => {
    expect(storedTopLeft(1)).toEqual([10, 70]); // top-left
    expect(storedTopLeft(2)).toEqual([110, 70]); // top-right (mirrored)
    expect(storedTopLeft(3)).toEqual([110, 20]); // bottom-right
    expect(storedTopLeft(4)).toEqual([10, 20]); // bottom-left
    expect(storedTopLeft(5)).toEqual([10, 70]); // transpose keeps it
    expect(storedTopLeft(6)).toEqual([110, 70]); // 90° clockwise
    expect(storedTopLeft(7)).toEqual([110, 20]);
    expect(storedTopLeft(8)).toEqual([10, 20]); // 90° counter-clockwise
  });

  it('always fills exactly the box', () => {
    for (let orientation = 1; orientation <= 8; orientation += 1) {
      const m = orientationMatrix(orientation, box);
      const corners = [
        apply(m, 0, 0),
        apply(m, 1, 0),
        apply(m, 0, 1),
        apply(m, 1, 1),
      ].map((point) => point.join(','));
      expect(new Set(corners)).toEqual(
        new Set(['10,20', '110,20', '10,70', '110,70']),
      );
      const mirrored = [2, 4, 5, 7].includes(orientation);
      expect(Math.sign(m[0] * m[3] - m[1] * m[2])).toBe(mirrored ? -1 : 1);
    }
  });

  it('swaps axes only for the rotated orientations', () => {
    expect([1, 2, 3, 4, 5, 6, 7, 8].map(orientationSwapsAxes)).toEqual([
      false,
      false,
      false,
      false,
      true,
      true,
      true,
      true,
    ]);
  });
});
