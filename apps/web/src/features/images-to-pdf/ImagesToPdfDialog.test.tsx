import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ImagesToPdfDialog } from './ImagesToPdfDialog';

describe('Images to PDF dialog', () => {
  it('describes local processing and starts with nothing to convert', () => {
    const markup = renderToStaticMarkup(
      <ImagesToPdfDialog onClose={() => {}} onOpenInWorkspace={() => true} />,
    );
    expect(markup).toContain('id="images-to-pdf-privacy"');
    expect(markup).toContain('Nothing is uploaded');
    expect(markup).toContain('type="file"');
    expect(markup).toContain('multiple');
    expect(markup).not.toContain('Open in Kagaz');
    expect(markup).toMatch(
      /<button type="submit" class="primary-button" disabled="">Create PDF/,
    );
    // Orientation follows the page size; fit is not the default.
    expect(markup).toContain('checked="" value="a4"');
  });
});
