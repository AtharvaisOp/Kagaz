import { describe, expect, it } from 'vitest';
import {
  normalizeQuarterTurn,
  visualRectToUser,
  visualSize,
  visualToUser,
  type PageGeometry,
  type QuarterTurn,
} from './visualPageBox';

const geometry = (rotation: QuarterTurn): PageGeometry => ({
  box: { x: 10, y: 20, width: 600, height: 800 },
  rotation,
  userUnit: 1,
});

describe('visual page geometry', () => {
  it('normalizes any /Rotate value onto a quarter turn', () => {
    expect(normalizeQuarterTurn(0)).toBe(0);
    expect(normalizeQuarterTurn(-90)).toBe(270);
    expect(normalizeQuarterTurn(450)).toBe(90);
    expect(normalizeQuarterTurn(Number.NaN)).toBe(0);
  });

  it('swaps the displayed size on quarter turns', () => {
    expect(visualSize(geometry(0))).toEqual({ width: 600, height: 800 });
    expect(visualSize(geometry(90))).toEqual({ width: 800, height: 600 });
  });

  // Visual top-left must land on the user-space corner a viewer shows there.
  it.each<[QuarterTurn, { x: number; y: number }]>([
    [0, { x: 10, y: 820 }],
    [90, { x: 10, y: 20 }],
    [180, { x: 610, y: 20 }],
    [270, { x: 610, y: 820 }],
  ])('maps the displayed top-left corner at /Rotate %i', (rotation, corner) => {
    const g = geometry(rotation);
    const size = visualSize(g);
    expect(visualToUser(g, { x: 0, y: size.height })).toEqual(corner);
  });

  it('maps a displayed rectangle to an upright user rectangle', () => {
    // Top strip of a page rotated 90° clockwise is the user-space left strip.
    const g = geometry(90);
    expect(
      visualRectToUser(g, { x: 0, y: 550, width: 800, height: 50 }),
    ).toEqual({ x: 10, y: 20, width: 50, height: 800 });
  });
});
