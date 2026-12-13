import type { Rect } from '../pdf-tools/model/visualPageBox';

const format = (points: number) => `${Math.round(points)}`;

/**
 * The first affected page as displayed, with the area that stays visible
 * outlined. Drawn from page geometry alone: no page rendering is needed.
 */
export function CropPreview({
  pageNumber,
  width,
  height,
  visible,
}: {
  readonly pageNumber: number;
  /** Displayed page size in points. */
  readonly width: number;
  readonly height: number;
  /** Area kept, in displayed coordinates with the origin at bottom-left. */
  readonly visible: Rect | null;
}) {
  // SVG y grows downward; flip the bottom-left based rectangle.
  const kept = visible
    ? {
        x: visible.x,
        y: height - visible.y - visible.height,
        width: visible.width,
        height: visible.height,
      }
    : null;
  const stroke = Math.max(width, height) / 160;
  const description = kept
    ? `Page ${pageNumber}: ${format(width)} × ${format(height)} pt, cropped to ${format(kept.width)} × ${format(kept.height)} pt.`
    : `Page ${pageNumber}: ${format(width)} × ${format(height)} pt.`;
  return (
    <figure className="page-tool-preview">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label={description}
        preserveAspectRatio="xMidYMid meet"
      >
        <rect x={0} y={0} width={width} height={height} className="page" />
        {kept ? (
          <>
            <path
              className="trimmed"
              fillRule="evenodd"
              d={`M0 0H${width}V${height}H0Z M${kept.x} ${kept.y}h${kept.width}v${kept.height}h${-kept.width}Z`}
            />
            <rect
              className="kept"
              x={kept.x}
              y={kept.y}
              width={kept.width}
              height={kept.height}
              strokeWidth={stroke}
            />
          </>
        ) : null}
      </svg>
      <figcaption>{description}</figcaption>
    </figure>
  );
}
