import type { PageScope } from '../../pdf-tools/model/pageScope';
import {
  visualRectToUser,
  visualSize,
  type PageGeometry,
  type Rect,
} from '../../pdf-tools/model/visualPageBox';

export type LengthUnit = 'mm' | 'pt';

/** Margins as the page is displayed: "top" is the visual top, even on rotated pages. */
export interface CropMargins {
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
  readonly left: number;
}

export interface CropSettings {
  readonly unit: LengthUnit;
  readonly margins: CropMargins;
  readonly scope: PageScope;
}

export const DEFAULT_CROP_SETTINGS: CropSettings = {
  unit: 'mm',
  margins: { top: 10, right: 10, bottom: 10, left: 10 },
  scope: { kind: 'all' },
};

/** Smallest visible width or height a crop may leave (half an inch). */
export const MIN_VISIBLE_POINTS = 36;
const MAX_MARGIN_POINTS = 14_400;

export const MARGIN_SIDES = ['top', 'right', 'bottom', 'left'] as const;

export function toPoints(value: number, unit: LengthUnit): number {
  return unit === 'mm' ? (value * 72) / 25.4 : value;
}

export function marginsInPoints(settings: CropSettings): CropMargins {
  const { margins, unit } = settings;
  return {
    top: toPoints(margins.top, unit),
    right: toPoints(margins.right, unit),
    bottom: toPoints(margins.bottom, unit),
    left: toPoints(margins.left, unit),
  };
}

/** Checks that do not depend on a page; null when the margins are usable. */
export function validateCropMargins(settings: CropSettings): string | null {
  const points = marginsInPoints(settings);
  for (const side of MARGIN_SIDES) {
    const value = points[side];
    if (!Number.isFinite(value) || value < 0)
      return `The ${side} margin must be zero or a positive number.`;
    if (value > MAX_MARGIN_POINTS)
      return `The ${side} margin is larger than any page.`;
  }
  if (MARGIN_SIDES.every((side) => points[side] === 0))
    return 'Enter at least one margin greater than zero.';
  return null;
}

export type CropRectResult =
  | {
      readonly ok: true;
      /** New CropBox in user space. */
      readonly box: Rect;
      /** Same rectangle in the displayed frame (origin bottom-left). */
      readonly visual: Rect;
    }
  | { readonly ok: false; readonly message: string };

/** The cropped visible box for one page, or why the crop is too large. */
export function cropRectForPage(
  geometry: PageGeometry,
  settings: CropSettings,
  pageNumber: number,
): CropRectResult {
  const invalid = validateCropMargins(settings);
  if (invalid) return { ok: false, message: invalid };
  const points = marginsInPoints(settings);
  const unit = geometry.userUnit;
  const size = visualSize(geometry);
  const visual: Rect = {
    x: points.left / unit,
    y: points.bottom / unit,
    width: size.width - (points.left + points.right) / unit,
    height: size.height - (points.top + points.bottom) / unit,
  };
  if (
    visual.width * unit < MIN_VISIBLE_POINTS ||
    visual.height * unit < MIN_VISIBLE_POINTS
  )
    return {
      ok: false,
      message: `These margins leave less than half an inch (36 pt) of page ${pageNumber} visible. Reduce the margins.`,
    };
  return { ok: true, box: visualRectToUser(geometry, visual), visual };
}
