import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { findTool } from '../pdf-tools/registry';
import { CropDialog } from './CropDialog';
import { CropPreview } from './CropPreview';

describe('crop dialog', () => {
  it('is registered as a browser-only organize tool', () => {
    expect(findTool('crop')).toMatchObject({
      kind: 'derivative',
      usesServer: false,
      category: 'organize',
    });
  });

  it('labels four margins in the chosen unit and blocks when export is blocked', () => {
    const markup = renderToStaticMarkup(
      <CropDialog
        prepareWorkspace={vi.fn()}
        blockReason="Place or cancel the pending visual signature."
        onClose={() => {}}
      />,
    );
    expect(markup).toContain('id="crop-privacy"');
    for (const side of ['Top', 'Right', 'Bottom', 'Left'])
      expect(markup).toMatch(
        new RegExp(`${side} \\((<!-- -->)?mm(<!-- -->)?\\)`),
      );
    expect(markup).toContain('pending visual signature');
    expect(markup).toMatch(/type="submit"[^>]*disabled/);
  });

  it('describes the preview for assistive technology', () => {
    const markup = renderToStaticMarkup(
      <CropPreview
        pageNumber={2}
        width={612}
        height={792}
        visible={{ x: 36, y: 36, width: 540, height: 720 }}
      />,
    );
    expect(markup).toContain(
      'aria-label="Page 2: 612 × 792 pt, cropped to 540 × 720 pt."',
    );
    expect(markup).toContain('class="kept"');
  });
});
