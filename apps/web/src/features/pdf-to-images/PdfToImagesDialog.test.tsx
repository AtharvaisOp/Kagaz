import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { PdfToImagesDialog } from './PdfToImagesDialog';

describe('PDF to images dialog', () => {
  const prepareWorkspace = vi.fn();

  it('offers format, resolution, quality and range without touching the PDF', () => {
    const markup = renderToStaticMarkup(
      <PdfToImagesDialog
        prepareWorkspace={prepareWorkspace}
        blockReason={null}
        onClose={() => {}}
      />,
    );
    expect(markup).toContain('id="pdf-to-images-privacy"');
    expect(markup).toContain('never leave this device');
    for (const label of [
      'JPG',
      'PNG',
      '72 DPI',
      '150 DPI',
      '300 DPI',
      'JPG quality',
    ])
      expect(markup).toContain(label);
    expect(markup).toContain('placeholder="All pages"');
    expect(prepareWorkspace).not.toHaveBeenCalled();
  });

  it('blocks conversion while the workspace cannot export', () => {
    const markup = renderToStaticMarkup(
      <PdfToImagesDialog
        prepareWorkspace={prepareWorkspace}
        blockReason="Finish the text edit first."
        onClose={() => {}}
      />,
    );
    expect(markup).toContain('Finish the text edit first.');
    expect(markup).toMatch(
      /<button type="submit" class="primary-button" disabled="">Convert/,
    );
  });
});
