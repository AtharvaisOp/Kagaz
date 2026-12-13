export type PageSizeOption = 'fit' | 'a4' | 'letter';
export type OrientationOption = 'auto' | 'portrait' | 'landscape';
export type MarginOption = 'none' | 'small' | 'large';

export interface ImagesToPdfOptions {
  readonly pageSize: PageSizeOption;
  /** Ignored for `fit`, where the page takes the image's shape. */
  readonly orientation: OrientationOption;
  readonly margin: MarginOption;
}

/** Portrait sizes in PDF points (1/72 in). */
const PAGE_SIZES = {
  a4: [595.28, 841.89],
  letter: [612, 792],
} as const;

const MARGINS: Record<MarginOption, number> = {
  none: 0,
  small: 18, // 0.25 in
  large: 36, // 0.5 in
};

/** Pixels without a known DPI are placed at the CSS reference of 96 per inch. */
export const POINTS_PER_PIXEL = 72 / 96;
/** The largest page PDF readers are required to support (200 in). */
export const MAX_PAGE_POINTS = 14400;

export interface PagePlacement {
  readonly pageWidth: number;
  readonly pageHeight: number;
  /** Box that receives the upright (orientation-corrected) image. */
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/**
 * Places an upright image of `imageWidth` × `imageHeight` pixels. Images
 * shrink to fit the printable area but never enlarge beyond 96 DPI, so small
 * screenshots stay sharp, and are centred on the page.
 */
export function placeImage(
  imageWidth: number,
  imageHeight: number,
  options: ImagesToPdfOptions,
): PagePlacement {
  if (!(imageWidth > 0 && imageHeight > 0))
    throw new RangeError('Image dimensions must be positive.');
  const margin = MARGINS[options.margin];
  const naturalWidth = imageWidth * POINTS_PER_PIXEL;
  const naturalHeight = imageHeight * POINTS_PER_PIXEL;

  if (options.pageSize === 'fit') {
    const limit = MAX_PAGE_POINTS - 2 * margin;
    const scale = Math.min(1, limit / naturalWidth, limit / naturalHeight);
    const width = naturalWidth * scale;
    const height = naturalHeight * scale;
    return {
      pageWidth: width + 2 * margin,
      pageHeight: height + 2 * margin,
      x: margin,
      y: margin,
      width,
      height,
    };
  }

  const [short, long] = PAGE_SIZES[options.pageSize];
  const landscape =
    options.orientation === 'landscape' ||
    (options.orientation === 'auto' && imageWidth > imageHeight);
  const pageWidth = landscape ? long : short;
  const pageHeight = landscape ? short : long;
  const scale = Math.min(
    1,
    (pageWidth - 2 * margin) / naturalWidth,
    (pageHeight - 2 * margin) / naturalHeight,
  );
  const width = naturalWidth * scale;
  const height = naturalHeight * scale;
  return {
    pageWidth,
    pageHeight,
    x: (pageWidth - width) / 2,
    y: (pageHeight - height) / 2,
    width,
    height,
  };
}

/** True when EXIF orientation `value` swaps the stored width and height. */
export function orientationSwapsAxes(value: number): boolean {
  return value >= 5 && value <= 8;
}

export type PdfMatrix = readonly [
  number,
  number,
  number,
  number,
  number,
  number,
];

/**
 * The `cm` matrix that draws a stored (un-rotated) image so it appears upright
 * in the box. PDF draws an image into the unit square with its first stored
 * row at the top; each EXIF orientation maps that square onto the box with a
 * rotation and/or mirror. Embedding the original bytes this way avoids
 * re-encoding a JPEG just to rotate it.
 */
export function orientationMatrix(
  orientation: number,
  box: {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
  },
): PdfMatrix {
  const { x, y, width: w, height: h } = box;
  switch (orientation) {
    case 2:
      return [-w, 0, 0, h, x + w, y];
    case 3:
      return [-w, 0, 0, -h, x + w, y + h];
    case 4:
      return [w, 0, 0, -h, x, y + h];
    case 5:
      return [0, -h, -w, 0, x + w, y + h];
    case 6:
      return [0, -h, w, 0, x, y + h];
    case 7:
      return [0, h, w, 0, x, y];
    case 8:
      return [0, h, -w, 0, x + w, y];
    default:
      return [w, 0, 0, h, x, y];
  }
}
