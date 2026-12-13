import { useState } from 'react';
import type { OcrMode, OcrOptions } from '@kagaz/shared-types';
import type { PdfExportController } from '../pdf-workspace/hooks/usePdfExport';
import { DerivativeResultActions } from '../pdf-heavy-tools/DerivativeResultActions';
import { usePdfDerivative } from '../pdf-heavy-tools/usePdfDerivative';
import { PdfToolDialog } from '../pdf-heavy-tools/PdfToolDialog';
import { uploadOcr, type OcrResultMetadata } from './ocrClient';

const MODES: readonly {
  readonly value: OcrMode;
  readonly title: string;
  readonly description: string;
}[] = [
  {
    value: 'skip',
    title: 'Scanned pages only',
    description:
      'Adds invisible searchable text to scanned pages. Pages with any existing text are skipped, including pages that also contain scanned regions. OCR does not edit the visible original text.',
  },
  {
    value: 'redo',
    title: 'Redo OCR',
    description:
      'Also recognizes scanned regions on pages that mix digital text and images, and replaces any earlier OCR layer. Visible digital text is kept.',
  },
  {
    value: 'force',
    title: 'Force OCR',
    description:
      'Converts every page to an image and recognizes it again. Use for broken text layers. Digital text becomes OCR text and may lose sharpness.',
  },
];

export function OcrDialog({
  prepareWorkspace,
  blockReason,
  onClose,
  onOpenInWorkspace,
}: {
  readonly prepareWorkspace: PdfExportController['prepareWorkspace'];
  readonly blockReason: string | null;
  readonly onClose: () => void;
  /** Replaces the workspace with the result; false when the user declines. */
  readonly onOpenInWorkspace?: (file: File) => boolean;
}) {
  const [mode, setMode] = useState<OcrMode>('skip');
  const [deskew, setDeskew] = useState(false);
  const [rotate, setRotate] = useState(false);
  const ocr = usePdfDerivative<OcrOptions, OcrResultMetadata>(
    prepareWorkspace,
    uploadOcr,
    'searchable',
  );
  const state = ocr.state,
    busy = state.status === 'preparing' || state.status === 'processing',
    locked = busy || state.status === 'success',
    // OCRmyPDF cannot straighten a page while preserving it for redo OCR.
    deskewAvailable = mode !== 'redo';
  const close = () => {
    ocr.cancel();
    onClose();
  };
  return (
    <PdfToolDialog id="ocr" title="OCR PDF" onClose={close}>
      <div id="ocr-privacy" className="compression-privacy">
        <p>
          This uploads the current PDF temporarily to the Kagaz server for OCR.
        </p>
        <p>
          Your file is not permanently stored. Ordinary editing and export
          remain browser-local.
        </p>
      </div>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (!blockReason)
            void ocr.start({
              language: 'eng',
              mode,
              deskew: deskewAvailable && deskew,
              rotate,
            });
        }}
      >
        <fieldset className="compression-presets" disabled={locked}>
          <legend>English OCR · which pages</legend>
          {MODES.map((option) => (
            <label key={option.value} className="compression-preset">
              <input
                type="radio"
                name="ocr-mode"
                value={option.value}
                checked={mode === option.value}
                onChange={() => setMode(option.value)}
              />
              <span>
                <strong>{option.title}</strong>
                <span>{option.description}</span>
              </span>
            </label>
          ))}
        </fieldset>
        <fieldset className="compression-presets" disabled={locked}>
          <legend>Page cleanup</legend>
          <label
            className="compression-preset"
            aria-disabled={!deskewAvailable || undefined}
          >
            <input
              type="checkbox"
              name="ocr-deskew"
              checked={deskewAvailable && deskew}
              disabled={!deskewAvailable}
              onChange={(event) => setDeskew(event.target.checked)}
            />
            <span>
              <strong>Straighten tilted scans</strong>
              <span>
                {deskewAvailable
                  ? 'Deskews recognized pages. The page image is replaced with the straightened version.'
                  : 'Not available with Redo OCR, which keeps each page as it is.'}
              </span>
            </span>
          </label>
          <label className="compression-preset">
            <input
              type="checkbox"
              name="ocr-rotate"
              checked={rotate}
              onChange={(event) => setRotate(event.target.checked)}
            />
            <span>
              <strong>Fix page orientation</strong>
              <span>
                Turns sideways or upside-down recognized pages upright.
              </span>
            </span>
          </label>
        </fieldset>
        <p className="compression-copy">
          Up to 10 MiB and 20 pages. Annotations and links stay on your device
          during OCR and are restored on the result. Recognition can be
          imperfect. Review the result before relying on its text.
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
                : 'Uploading and processing English OCR on the server…'}
            </p>
          ) : null}
          {state.status === 'cancelled' ? (
            <p className="compression-copy">
              OCR cancelled. Your workspace is intact.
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
                Searchable PDF ready. English OCR added text to{' '}
                {state.metadata.pagesOcred}{' '}
                {state.metadata.pagesOcred === 1 ? 'page' : 'pages'};{' '}
                {state.metadata.pagesSkipped} skipped.
                {state.metadata.annotationsRestored > 0
                  ? ` Restored ${state.metadata.annotationsRestored} ${
                      state.metadata.annotationsRestored === 1
                        ? 'annotation'
                        : 'annotations'
                    }.`
                  : ''}
              </p>
              <p>
                {(state.metadata.originalBytes / 1024).toFixed(1)} KiB input ·{' '}
                {(state.metadata.outputBytes / 1024).toFixed(1)} KiB output
              </p>
            </div>
          ) : null}
        </div>
        <p className="compression-copy">
          Creates a separate PDF. Download it, or open it in Kagaz to replace
          the current workspace.
        </p>
        <div className="extract-dialog-actions">
          <button
            type="button"
            className="text-button"
            onClick={busy ? ocr.cancel : close}
          >
            {busy ? 'Cancel OCR' : 'Close'}
          </button>
          {state.status === 'success' ? (
            <DerivativeResultActions
              downloadLabel="Download searchable PDF"
              onDownload={ocr.download}
              onOpenInWorkspace={
                onOpenInWorkspace
                  ? () => ocr.openInWorkspace(onOpenInWorkspace)
                  : undefined
              }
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
                  ? 'Retry OCR'
                  : 'Start OCR'}
            </button>
          )}
        </div>
      </form>
    </PdfToolDialog>
  );
}
