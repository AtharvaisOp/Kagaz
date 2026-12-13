import { describe, expect, it } from 'vitest';
import { uniqueSourcePages } from './useAutoLocalOcr';
import { recognitionScale } from './runtime/recognizePage';
import type { WorkspacePage } from '../pdf-workspace/model/types';

const page = (id: string, source: string, index: number) =>
  ({
    id,
    sourceDocumentId: source,
    sourcePageIndex: index,
    rotationDelta: 0,
  }) as WorkspacePage;

describe('automatic local OCR scheduling', () => {
  it('recognizes each source page once, in workspace order', () => {
    expect(
      uniqueSourcePages([
        page('p2', 's', 1),
        page('p1', 's', 0),
        page('p2-copy', 's', 1),
      ]),
    ).toEqual([
      { sourceDocumentId: 's', sourcePageIndex: 1 },
      { sourceDocumentId: 's', sourcePageIndex: 0 },
    ]);
  });

  it('targets ~300 DPI but bounds the raster to 12 megapixels', () => {
    expect(recognitionScale(612, 792)).toBeCloseTo(300 / 72);
    const large = recognitionScale(1008, 1008);
    expect(1008 * large * 1008 * large).toBeLessThanOrEqual(12_000_001);
  });
});
