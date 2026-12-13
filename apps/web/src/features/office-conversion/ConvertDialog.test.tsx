import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { ConvertDialog } from './ConvertDialog';

describe('Office conversion dialog', () => {
  it('offers Open in Kagaz only after conversion and explains replacing the workspace', () => {
    const open = vi.fn(() => true);
    const markup = renderToStaticMarkup(
      <ConvertDialog onClose={() => {}} onOpenInWorkspace={open} />,
    );
    expect(markup).toContain('Convert');
    expect(markup).not.toContain('Open in Kagaz');
    expect(markup).toContain(
      'open it in Kagaz to\n          replace the current workspace'.replace(
        /\s+/g,
        ' ',
      ),
    );
    expect(open).not.toHaveBeenCalled();
  });
});
