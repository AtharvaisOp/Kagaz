import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { findTool } from '../pdf-tools/registry';
import { PageNumbersDialog } from './PageNumbersDialog';

describe('page numbers dialog', () => {
  it('is registered as a browser-only derivative tool', () => {
    expect(findTool('page-numbers')).toMatchObject({
      kind: 'derivative',
      usesServer: false,
      category: 'edit',
    });
  });

  it('states it stays local and offers every position and format', () => {
    const markup = renderToStaticMarkup(
      <PageNumbersDialog
        prepareWorkspace={vi.fn()}
        blockReason={null}
        onClose={() => {}}
      />,
    );
    expect(markup).toContain('id="page-numbers-privacy"');
    expect(markup).toContain('Your PDF is never uploaded.');
    for (const label of [
      'Top left',
      'Top center',
      'Top right',
      'Bottom left',
      'Bottom center',
      'Bottom right',
    ])
      expect(markup).toContain(`aria-label="${label}"`);
    expect(markup).toContain('Page 1 of 9');
    expect(markup).toContain('Bates numbering');
    expect(markup).toContain('Reading the current PDF');
    // Disabled until the workspace page count is known.
    expect(markup).toMatch(/type="submit"[^>]*disabled/);
  });

  it('shows the export block and does not read the workspace', () => {
    const prepare = vi.fn();
    const markup = renderToStaticMarkup(
      <PageNumbersDialog
        prepareWorkspace={prepare}
        blockReason="Finish or cancel the active text edit first."
        onClose={() => {}}
      />,
    );
    expect(markup).toContain('role="alert"');
    expect(markup).toContain('active text edit');
    expect(prepare).not.toHaveBeenCalled();
  });
});
