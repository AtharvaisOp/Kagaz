import { useState } from 'react';
import type { UnlockMetadata } from '@kagaz/shared-types';
import { DerivativeResultActions } from '../pdf-heavy-tools/DerivativeResultActions';
import { PdfToolDialog } from '../pdf-heavy-tools/PdfToolDialog';
import { useDerivative } from '../pdf-heavy-tools/usePdfDerivative';
import type { StandaloneToolProps } from '../pdf-tools/types';
import { PasswordField } from './PasswordField';
import {
  MAX_SECURITY_INPUT_BYTES,
  passwordProblem,
  unlockedFileName,
  uploadUnlock,
} from './securityClient';

export function UnlockDialog({
  onClose,
  onOpenInWorkspace,
}: StandaloneToolProps) {
  const [file, setFile] = useState<File | null>(null);
  const [password, setPassword] = useState('');
  const [attempted, setAttempted] = useState(false);
  const fileProblem = !file
    ? 'Choose a PDF.'
    : file.size === 0 || file.size > MAX_SECURITY_INPUT_BYTES
      ? 'Choose a non-empty PDF up to 20 MiB.'
      : null;
  const problem = passwordProblem(password);
  const unlock = useDerivative<
    { readonly file: File; readonly password: string },
    UnlockMetadata
  >(async (selection, signal, onProcessing) => {
    const response = await uploadUnlock(
      selection.file,
      selection.password,
      signal,
      onProcessing,
    );
    return { ...response, fileName: unlockedFileName(selection.file.name) };
  });
  const state = unlock.state;
  const busy = state.status === 'preparing' || state.status === 'processing';
  const locked = busy || state.status === 'success';
  const close = () => {
    unlock.cancel();
    onClose();
  };
  const resetOnEdit = () => {
    if (state.status !== 'idle') unlock.reset();
  };
  return (
    <PdfToolDialog id="unlock" title="Unlock PDF" onClose={close}>
      <div id="unlock-privacy" className="compression-privacy">
        <p>
          Unlocking uploads the selected PDF and its password to the Kagaz
          server, which removes the encryption.
        </p>
        <p>
          Nothing is sent until you choose Unlock. The file and password are
          used only for this request: they are not stored or logged, and
          temporary files are deleted afterwards.
        </p>
      </div>
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          setAttempted(true);
          if (!file || fileProblem || problem) return;
          void unlock.start({ file, password });
        }}
      >
        <div className="conversion-file">
          <label htmlFor="unlock-file">Encrypted PDF</label>
          <input
            id="unlock-file"
            type="file"
            accept="application/pdf,.pdf"
            disabled={locked}
            aria-describedby="unlock-file-hint"
            onChange={(event) => {
              resetOnEdit();
              setFile(event.target.files?.[0] ?? null);
            }}
          />
          <p id="unlock-file-hint" className="compression-copy">
            Up to 20 MiB. You need the password that opens the PDF, or its owner
            password.
          </p>
          {file ? (
            <p className="conversion-selected" role="status">
              <strong>{file.name}</strong>
              <span>{(file.size / 1024).toFixed(1)} KiB</span>
            </p>
          ) : null}
          {attempted && fileProblem ? (
            <p className="extract-dialog-error" role="alert">
              {fileProblem}
            </p>
          ) : null}
        </div>
        <div className="security-fields">
          <PasswordField
            id="unlock-password"
            label="Password"
            value={password}
            onChange={(value) => {
              resetOnEdit();
              setPassword(value);
            }}
            error={attempted ? problem : null}
            disabled={locked}
          />
        </div>
        <div aria-live="polite" aria-atomic="true" aria-busy={busy}>
          {busy ? (
            <p className="compression-progress" role="status">
              <span className="export-status-dot" aria-hidden="true" />
              Uploading and unlocking on the server…
            </p>
          ) : null}
          {state.status === 'cancelled' ? (
            <p className="compression-copy">Unlocking cancelled.</p>
          ) : null}
          {state.status === 'error' ? (
            <p className="extract-dialog-error" role="alert">
              {state.message}
            </p>
          ) : null}
          {state.status === 'success' ? (
            <div className="compression-result">
              <p>
                Unlocked · {state.metadata.pages}{' '}
                {state.metadata.pages === 1 ? 'page' : 'pages'} · no password
                needed to open the result
              </p>
            </div>
          ) : null}
        </div>
        <p className="compression-copy">
          The result is a separate, unencrypted PDF. Download it, or open it in
          Kagaz to replace the current workspace.
        </p>
        <div className="extract-dialog-actions">
          <button
            type="button"
            className="text-button"
            onClick={busy ? unlock.cancel : close}
          >
            {busy ? 'Cancel unlocking' : 'Close'}
          </button>
          {state.status === 'success' ? (
            <DerivativeResultActions
              downloadLabel="Download PDF"
              onDownload={unlock.download}
              onOpenInWorkspace={
                onOpenInWorkspace
                  ? () => unlock.openInWorkspace(onOpenInWorkspace)
                  : undefined
              }
            />
          ) : (
            <button type="submit" className="primary-button" disabled={busy}>
              {busy
                ? 'Working…'
                : state.status === 'error' || state.status === 'cancelled'
                  ? 'Retry unlock'
                  : 'Unlock'}
            </button>
          )}
        </div>
      </form>
    </PdfToolDialog>
  );
}
