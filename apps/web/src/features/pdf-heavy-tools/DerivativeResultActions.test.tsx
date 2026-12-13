import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { DerivativeResultActions } from './DerivativeResultActions';

describe('DerivativeResultActions', () => {
  it('offers Open in Kagaz as a secondary button before the primary download', () => {
    const markup = renderToStaticMarkup(
      <DerivativeResultActions
        downloadLabel="Download searchable PDF"
        onDownload={() => {}}
        onOpenInWorkspace={() => {}}
      />,
    );
    expect(markup).toMatch(
      /<button type="button" class="text-button">.*Open in Kagaz<\/button>/,
    );
    expect(markup).toMatch(
      /<button type="button" class="primary-button">.*Download searchable PDF<\/button>/,
    );
    expect(markup.indexOf('Open in Kagaz')).toBeLessThan(
      markup.indexOf('Download searchable PDF'),
    );
  });

  it('shows only the download when the host cannot open results', () => {
    const markup = renderToStaticMarkup(
      <DerivativeResultActions
        downloadLabel="Download PDF"
        onDownload={() => {}}
      />,
    );
    expect(markup).not.toContain('Open in Kagaz');
    expect(markup).toContain('Download PDF');
  });
});
