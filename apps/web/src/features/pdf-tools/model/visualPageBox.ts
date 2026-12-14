/**
 * Pure geometry for placing content at a page's *visual* position.
 *
 * A PDF page is shown through its visible box (CropBox clipped to MediaBox)
 * and then turned clockwise by /Rotate. Tools that let people say "top left"
 * or "crop the bottom" must work in that displayed frame, not in raw user
 * space, or the result lands on the wrong edge of rotated or cropped pages.
 *
 * Visual coordinates here have their origin at the displayed bottom-left
 * corner, x to the right and y up, in the same units as user space.
 */

export type QuarterTurn = 0 | 90 | 180 | 270;

export interface Rect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface PageGeometry {
  /** Visible box in user space. */
  readonly box: Rect;
  /** Clockwise display rotation (/Rotate). */
  readonly rotation: QuarterTurn;
  /** /UserUnit: user-space units per 1/72 inch. Usually 1. */
  readonly userUnit: number;
}

export interface Point {
  readonly x: number;
  readonly y: number;
}

/** Map any /Rotate value onto 0, 90, 180 or 270 (PDF requires multiples of 90). */
export function normalizeQuarterTurn(angle: number): QuarterTurn {
  if (!Number.isFinite(angle)) return 0;
  const turns = Math.round(angle / 90);
  const normalized = (((turns % 4) + 4) % 4) * 90;
  return normalized as QuarterTurn;
}

export function visualSize(geometry: PageGeometry): {
  readonly width: number;
  readonly height: number;
} {
  const { width, height } = geometry.box;
  return geometry.rotation === 90 || geometry.rotation === 270
    ? { width: height, height: width }
    : { width, height };
}

/** Convert a point in the displayed frame to PDF user space. */
export function visualToUser(geometry: PageGeometry, point: Point): Point {
  const { x, y, width: w, height: h } = geometry.box;
  const { x: vx, y: vy } = point;
  switch (geometry.rotation) {
    case 0:
      return { x: x + vx, y: y + vy };
    case 90:
      return { x: x + w - vy, y: y + vx };
    case 180:
      return { x: x + w - vx, y: y + h - vy };
    case 270:
      return { x: x + vy, y: y + h - vx };
  }
}

/** Convert a rectangle in the displayed frame to an upright user-space rect. */
export function visualRectToUser(geometry: PageGeometry, rect: Rect): Rect {
  const a = visualToUser(geometry, { x: rect.x, y: rect.y });
  const b = visualToUser(geometry, {
    x: rect.x + rect.width,
    y: rect.y + rect.height,
  });
  return {
    x: Math.min(a.x, b.x),
    y: Math.min(a.y, b.y),
    width: Math.abs(a.x - b.x),
    height: Math.abs(a.y - b.y),
  };
}

/**
 * Counter-clockwise rotation (pdf-lib `rotate`) that makes text drawn in
 * user space read upright once the viewer applies /Rotate.
 */
export function uprightTextRotation(geometry: PageGeometry): QuarterTurn {
  return geometry.rotation;
}
