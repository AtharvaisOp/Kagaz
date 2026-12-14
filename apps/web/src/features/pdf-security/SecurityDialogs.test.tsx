import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { ProtectDialog } from './ProtectDialog';
import { UnlockDialog } from './UnlockDialog';

describe('security dialogs', () => {
  it('explains the upload before Protect and never offers Open in Kagaz', () => {
    const prepare = vi.fn();
    const markup = renderToStaticMarkup(
      <ProtectDialog
        prepareWorkspace={prepare}
        blockReason={null}
        onClose={() => {}}
        onOpenInWorkspace={() => true}
      />,
    );
    expect(markup).toContain('id="protect-privacy"');
    expect(markup).toContain('Nothing is sent until you choose Protect');
    expect(markup).toContain('type="password"');
    expect(markup).toContain('autoComplete="off"');
    expect(markup).toContain('Show open password');
    expect(markup).toContain('Owner password (optional)');
    for (const name of ['print', 'copy', 'modify', 'annotate'])
      expect(markup).toContain(`name="protect-${name}"`);
    expect(markup).not.toContain('Open in Kagaz');
    expect(prepare).not.toHaveBeenCalled();
  });

  it('asks for a PDF and a password before Unlock', () => {
    const markup = renderToStaticMarkup(
      <UnlockDialog onClose={() => {}} onOpenInWorkspace={() => true} />,
    );
    expect(markup).toContain('id="unlock-privacy"');
    expect(markup).toContain('id="unlock-file"');
    expect(markup).toContain('id="unlock-password"');
    expect(markup).not.toContain('Open in Kagaz');
  });
});
