import { useState } from 'react';
import type { PdfPermissions, ProtectionMetadata } from '@kagaz/shared-types';
import { DerivativeResultActions } from '../pdf-heavy-tools/DerivativeResultActions';
import { PdfToolDialog } from '../pdf-heavy-tools/PdfToolDialog';
import { usePdfDerivative } from '../pdf-heavy-tools/usePdfDerivative';
import type { DerivativeToolProps } from '../pdf-tools/types';
import { PasswordField } from './PasswordField';
import {
  uploadProtection,
  validateProtection,
  type ProtectSelection,
} from './securityClient';

const PERMISSIONS: readonly {
  readonly key: keyof PdfPermissions;
  readonly label: string;
  readonly detail: string;
}[] = [
  { key: 'print', label: 'Printing', detail: 'Print at full quality' },
  {
    key: 'copy',
    label: 'Copying text and images',
    detail: 'Select and copy content',
  },
  {
    key: 'modify',
    label: 'Modifying',
    detail: 'Edit content, insert or remove pages',
  },
  {
    key: 'annotate',
    label: 'Annotating and forms',
    detail: 'Add comments and fill form fields',
  },
];

export function ProtectDialog({
  prepareWorkspace,
  blockReason,
  onClose,
}: DerivativeToolProps) {
  const [userPassword, setUserPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [ownerPassword, setOwnerPassword] = useState('');
  const [permissions, setPermissions] = useState<PdfPermissions>({
    print: true,
    copy: true,
    modify: true,
    annotate: true,
  });
  const [attempted, setAttempted] = useState(false);
  const protection = usePdfDerivative<ProtectSelection, ProtectionMetadata>(
    prepareWorkspace,
    uploadProtection,
    'protected',
  );
  const state = protection.state;
  const busy = state.status === 'preparing' || state.status === 'processing';
  const locked = busy || state.status === 'success';
  const problems = validateProtection(
    userPassword,
    confirmation,
    ownerPassword,
  );
  const invalid = Boolean(problems.user ?? problems.confirm ?? problems.owner);
  const close = () => {
    protection.cancel();
    onClose();
  };
  const edit = (update: () => void) => {
    if (state.status === 'error' || state.status === 'cancelled')
      protection.reset();
    update();
  };
  return (
    <PdfToolDialog id="protect" title="Protect PDF" onClose={close}>
      <div id="protect-privacy" className="compression-privacy">
        <p>
          Protecting uploads the current PDF and the passwords you enter to the
          Kagaz server, which encrypts it with AES-256.
        </p>
        <p>
          Nothing is sent until you choose Protect. The file and passwords are
          used only for this request: they are not stored or logged, and
          temporary files are deleted afterwards.
        </p>
      </div>
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          setAttempted(true);
          if (blockReason || invalid) return;
          void protection.start({ userPassword, ownerPassword, permissions });
        }}
      >
        <div className="security-fields">
          <PasswordField
            id="protect-password"
            label="Open password"
            value={userPassword}
            onChange={(value) => edit(() => setUserPassword(value))}
            hint="Required to open the PDF. Kagaz cannot recover it if forgotten."
            error={attempted ? problems.user : null}
            disabled={locked}
            autoFocus
          />
          <PasswordField
            id="protect-confirm"
            label="Confirm password"
            value={confirmation}
            onChange={(value) => edit(() => setConfirmation(value))}
            error={attempted && !problems.user ? problems.confirm : null}
            disabled={locked}
          />
          <PasswordField
            id="protect-owner"
            label="Owner password (optional)"
            value={ownerPassword}
            onChange={(value) => edit(() => setOwnerPassword(value))}
            hint="Lets you change the permissions below later. Leave empty to lock them with a random password nobody knows."
            error={attempted ? problems.owner : null}
            disabled={locked}
          />
        </div>
        <fieldset className="compression-presets" disabled={locked}>
          <legend>Allow people with the open password to</legend>
          {PERMISSIONS.map((permission) => (
            <label className="compression-preset" key={permission.key}>
              <input
                type="checkbox"
                name={`protect-${permission.key}`}
                checked={permissions[permission.key]}
                onChange={(event) =>
                  edit(() =>
                    setPermissions((current) => ({
                      ...current,
                      [permission.key]: event.target.checked,
                    })),
                  )
                }
              />
              <span>
                <strong>{permission.label}</strong>
                <span>{permission.detail}</span>
              </span>
            </label>
          ))}
        </fieldset>
        <p className="compression-copy">
          Permissions are honoured by standard PDF readers but are not a
          substitute for the open password. Up to 20 MiB.
        </p>
        {blockReason ? (
          <p className="extract-dialog-error" role="alert">
            {blockReason}
          </p>
        ) : null}
        <div aria-live="polite" aria-atomic="true" aria-busy={busy}>
          {busy ? (
            <p className="compression-progress" role="status">
              <span className="export-status-dot" aria-hidden="true" />
              {state.status === 'preparing'
                ? 'Preparing the current PDF in your browser…'
                : 'Uploading and encrypting on the server…'}
            </p>
          ) : null}
          {state.status === 'cancelled' ? (
            <p className="compression-copy">
              Protection cancelled. Your workspace is intact.
            </p>
          ) : null}
          {state.status === 'error' ? (
            <p className="extract-dialog-error" role="alert">
              {state.message}
            </p>
          ) : null}
          {state.status === 'success' ? (
            <div className="compression-result">
              <p>
                Protected with AES-256 · {state.metadata.pages}{' '}
                {state.metadata.pages === 1 ? 'page' : 'pages'}
              </p>
              <p>
                Download it now. Kagaz keeps your workspace unchanged and does
                not open encrypted files until they are unlocked.
              </p>
            </div>
          ) : null}
        </div>
        <div className="extract-dialog-actions">
          <button
            type="button"
            className="text-button"
            onClick={busy ? protection.cancel : close}
          >
            {busy ? 'Cancel protection' : 'Close'}
          </button>
          {state.status === 'success' ? (
            <DerivativeResultActions
              downloadLabel="Download protected PDF"
              onDownload={protection.download}
            />
          ) : (
            <button
              type="submit"
              className="primary-button"
              disabled={busy || Boolean(blockReason)}
            >
              {busy
                ? 'Working…'
                : state.status === 'error' || state.status === 'cancelled'
                  ? 'Retry protection'
                  : 'Protect'}
            </button>
          )}
        </div>
      </form>
    </PdfToolDialog>
  );
}
