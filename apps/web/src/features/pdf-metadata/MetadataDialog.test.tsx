import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { findTool } from '../pdf-tools/registry';
import { MetadataDialog } from './MetadataDialog';

describe('metadata dialog', () => {
  it('is registered as a browser-only derivative tool', () => {
    expect(findTool('metadata')).toMatchObject({
      kind: 'derivative',
      usesServer: false,
    });
  });

  it('labels every field and offers removing all metadata', () => {
    const markup = renderToStaticMarkup(
      <MetadataDialog
        prepareWorkspace={vi.fn()}
        blockReason={null}
        onClose={() => {}}
      />,
    );
    expect(markup).toContain('id="metadata-privacy"');
    for (const field of [
      'title',
      'author',
      'subject',
      'keywords',
      'creator',
      'producer',
    ])
      expect(markup).toContain(`for="metadata-field-${field}"`);
    expect(markup).toContain('Remove all metadata');
    // Field ids must not collide with the dialog's heading id.
    expect(markup.match(/id="metadata-title"/g)).toHaveLength(1);
    expect(markup).toMatch(/type="submit"[^>]*disabled/);
  });
});
