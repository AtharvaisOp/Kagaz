import { useEffect, useRef, useState } from 'react';
import { DerivativeResultActions } from '../pdf-heavy-tools/DerivativeResultActions';
import { PdfToolDialog } from '../pdf-heavy-tools/PdfToolDialog';
import { useDerivative } from '../pdf-heavy-tools/usePdfDerivative';
import { LocalPrivacyNote, SnapshotNotice } from '../pdf-tools/PageToolParts';
import type { DerivativeToolProps } from '../pdf-tools/types';
import {
  derivativeFileName,
  useWorkspaceSnapshot,
} from '../pdf-tools/useWorkspaceSnapshot';
import {
  EMPTY_METADATA,
  MAX_METADATA_LENGTH,
  METADATA_FIELDS,
  mergeMetadata,
  validateMetadata,
  type MetadataChange,
  type PdfMetadataFields,
} from './model/metadataFields';
import type { MetadataInspection } from './model/pdfMetadata';

const ID = 'metadata';

async function inspectMetadata(bytes: Uint8Array): Promise<MetadataInspection> {
  const model = await import('./model/pdfMetadata');
  return model.readPdfMetadata(bytes);
}

export function MetadataDialog({
  prepareWorkspace,
  blockReason,
  onClose,
  onOpenInWorkspace,
  readSourceInfo,
}: DerivativeToolProps) {
  const [fields, setFields] = useState<PdfMetadataFields>(EMPTY_METADATA);
  const [mode, setMode] = useState<MetadataChange['kind']>('update');
  const edited = useRef(false);
  const snapshot = useWorkspaceSnapshot(
    prepareWorkspace,
    blockReason,
    inspectMetadata,
  );
  const ready = snapshot.state.status === 'ready' ? snapshot.state.info : null;
  useEffect(() => {
    if (!ready) return;
    let active = true;
    void (async () => {
      const source = readSourceInfo ? await readSourceInfo() : null;
      if (active && !edited.current)
        setFields(mergeMetadata(ready.fields, source));
    })();
    return () => {
      active = false;
    };
  }, [ready, readSourceInfo]);
  const run = useDerivative<MetadataChange, { removedXmp: boolean }>(
    async (change, signal) => {
      const source = await snapshot.source(signal);
      signal.throwIfAborted();
      const { writePdfMetadata } = await import('./model/pdfMetadata');
      const result = await writePdfMetadata(source.bytes, change);
      signal.throwIfAborted();
      return {
        bytes: result.bytes,
        metadata: { removedXmp: result.removedXmp },
        fileName: derivativeFileName(source.fileName, 'metadata'),
      };
    },
  );
  const state = run.state;
  const busy = state.status === 'preparing' || state.status === 'processing';
  const fieldError = mode === 'update' ? validateMetadata(fields) : null;
  const canRun = !blockReason && !busy && !fieldError && ready !== null;
  const invalidate = () => {
    if (state.status === 'success' || state.status === 'error') run.reset();
  };
  const close = () => {
    run.cancel();
    onClose();
  };
  return (
    <PdfToolDialog
      id={ID}
      title="Edit metadata"
      onClose={close}
      className="extract-dialog compress-dialog page-tool-dialog"
    >
      <LocalPrivacyNote id={ID} />
      <form
        className="page-tool-form"
        onSubmit={(event) => {
          event.preventDefault();
          if (canRun)
            void run.start(
              mode === 'clear' ? { kind: 'clear' } : { kind: 'update', fields },
            );
        }}
      >
        <fieldset className="page-tool-choice" disabled={busy}>
          <legend>Action</legend>
          <div className="page-tool-segmented">
            <label>
              <input
                type="radio"
                name={`${ID}-mode`}
                checked={mode === 'update'}
                onChange={() => {
                  invalidate();
                  setMode('update');
                }}
              />
              Edit fields
            </label>
            <label>
              <input
                type="radio"
                name={`${ID}-mode`}
                checked={mode === 'clear'}
                onChange={() => {
                  invalidate();
                  setMode('clear');
                }}
              />
              Remove all metadata
            </label>
          </div>
          {mode === 'clear' ? (
            <p className="extract-dialog-hint">
              Removes the document information dictionary and the XMP metadata
              stream, so the PDF no longer records a title, author, software or
              dates.
            </p>
          ) : null}
        </fieldset>
        <fieldset
          className="page-tool-choice"
          disabled={busy || mode === 'clear' || ready === null}
        >
          <legend>Document properties</legend>
          <div className="page-tool-grid">
            {METADATA_FIELDS.map((field) => (
              <div className="page-tool-field" key={field.key}>
                <label htmlFor={`${ID}-field-${field.key}`}>
                  {field.label}
                </label>
                <input
                  id={`${ID}-field-${field.key}`}
                  value={mode === 'clear' ? '' : fields[field.key]}
                  maxLength={MAX_METADATA_LENGTH}
                  placeholder={'hint' in field ? field.hint : undefined}
                  onChange={(event) => {
                    invalidate();
                    edited.current = true;
                    const value = event.target.value;
                    setFields((current) => ({
                      ...current,
                      [field.key]: value,
                    }));
                  }}
                />
              </div>
            ))}
          </div>
          <p className="extract-dialog-hint">
            Prefilled from the original file where it has a value. Empty fields
            are left out of the PDF.
          </p>
        </fieldset>
        {blockReason ? (
          <p className="extract-dialog-error" role="alert">
            {blockReason}
          </p>
        ) : fieldError ? (
          <p className="extract-dialog-error" role="alert">
            {fieldError}
          </p>
        ) : null}
        <div aria-live="polite" aria-atomic="true" aria-busy={busy}>
          <SnapshotNotice state={snapshot.state} />
          {busy ? (
            <p className="compression-progress" role="status">
              <span className="export-status-dot" aria-hidden="true" />
              Writing metadata in your browser…
            </p>
          ) : null}
          {state.status === 'error' ? (
            <p className="extract-dialog-error" role="alert">
              {state.message}
            </p>
          ) : null}
          {state.status === 'success' ? (
            <p className="page-tool-success" role="status">
              {mode === 'clear'
                ? 'All document metadata removed.'
                : state.metadata.removedXmp
                  ? 'Metadata updated. Older XMP metadata was removed so readers show these values.'
                  : 'Metadata updated.'}
            </p>
          ) : null}
        </div>
        <div className="extract-dialog-actions">
          <button
            type="button"
            className="text-button"
            onClick={busy ? run.cancel : close}
          >
            {busy ? 'Cancel' : 'Close'}
          </button>
          {state.status === 'success' ? (
            <DerivativeResultActions
              downloadLabel="Download PDF"
              onDownload={run.download}
              onOpenInWorkspace={
                onOpenInWorkspace
                  ? () => run.openInWorkspace(onOpenInWorkspace)
                  : undefined
              }
            />
          ) : (
            <button type="submit" className="primary-button" disabled={!canRun}>
              {busy
                ? 'Working…'
                : mode === 'clear'
                  ? 'Remove metadata'
                  : 'Save metadata'}
            </button>
          )}
        </div>
      </form>
    </PdfToolDialog>
  );
}
