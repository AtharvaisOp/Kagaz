import { useState } from 'react';
import { DerivativeResultActions } from '../pdf-heavy-tools/DerivativeResultActions';
import { PdfToolDialog } from '../pdf-heavy-tools/PdfToolDialog';
import { useDerivative } from '../pdf-heavy-tools/usePdfDerivative';
import {
  LocalPrivacyNote,
  PageScopeField,
  SnapshotNotice,
} from '../pdf-tools/PageToolParts';
import { numberFrom } from '../pdf-tools/model/numberInput';
import { resolvePageScope, type PageScope } from '../pdf-tools/model/pageScope';
import {
  visualSize,
  type PageGeometry,
} from '../pdf-tools/model/visualPageBox';
import type { DerivativeToolProps } from '../pdf-tools/types';
import {
  derivativeFileName,
  useWorkspaceSnapshot,
} from '../pdf-tools/useWorkspaceSnapshot';
import { CropPreview } from './CropPreview';
import {
  DEFAULT_CROP_SETTINGS,
  MARGIN_SIDES,
  cropRectForPage,
  toPoints,
  validateCropMargins,
  type CropSettings,
  type LengthUnit,
} from './model/cropSettings';

const ID = 'crop';
type Side = (typeof MARGIN_SIDES)[number];
type MarginText = Readonly<Record<Side, string>>;

const SIDE_LABEL: Readonly<Record<Side, string>> = {
  top: 'Top',
  right: 'Right',
  bottom: 'Bottom',
  left: 'Left',
};

const initialMargins: MarginText = {
  top: String(DEFAULT_CROP_SETTINGS.margins.top),
  right: String(DEFAULT_CROP_SETTINGS.margins.right),
  bottom: String(DEFAULT_CROP_SETTINGS.margins.bottom),
  left: String(DEFAULT_CROP_SETTINGS.margins.left),
};

/** Re-express a margin in the other unit so switching units keeps the crop. */
function convert(value: string, from: LengthUnit, to: LengthUnit): string {
  const number = numberFrom(value);
  if (!Number.isFinite(number) || from === to) return value;
  const points = toPoints(number, from);
  const converted = to === 'mm' ? (points * 25.4) / 72 : points;
  return String(Math.round(converted * 100) / 100);
}

async function inspectPages(
  bytes: Uint8Array,
): Promise<readonly PageGeometry[]> {
  const model = await import('./model/applyCrop');
  return model.inspectCropPages(bytes);
}

export function CropDialog({
  prepareWorkspace,
  blockReason,
  onClose,
  onOpenInWorkspace,
}: DerivativeToolProps) {
  const [unit, setUnit] = useState<LengthUnit>(DEFAULT_CROP_SETTINGS.unit);
  const [margins, setMargins] = useState<MarginText>(initialMargins);
  const [scope, setScope] = useState<PageScope>({ kind: 'all' });
  const snapshot = useWorkspaceSnapshot(
    prepareWorkspace,
    blockReason,
    inspectPages,
  );
  const run = useDerivative<CropSettings, { croppedPages: number }>(
    async (settings, signal) => {
      const source = await snapshot.source(signal);
      signal.throwIfAborted();
      const { applyCrop } = await import('./model/applyCrop');
      const result = await applyCrop(source.bytes, settings, signal);
      return {
        bytes: result.bytes,
        metadata: { croppedPages: result.croppedPages },
        fileName: derivativeFileName(source.fileName, 'cropped'),
      };
    },
  );
  const state = run.state;
  const busy = state.status === 'preparing' || state.status === 'processing';
  const pages = snapshot.state.status === 'ready' ? snapshot.state.info : null;
  const settings: CropSettings = {
    unit,
    scope,
    margins: {
      top: numberFrom(margins.top),
      right: numberFrom(margins.right),
      bottom: numberFrom(margins.bottom),
      left: numberFrom(margins.left),
    },
  };
  const resolved = pages ? resolvePageScope(scope, pages.length) : null;
  const targets = resolved?.ok ? resolved.indexes : [];
  const marginError = validateCropMargins(settings);
  // Every targeted page must keep 36 pt; report the first that would not.
  let pageError: string | null = null;
  if (pages && !marginError) {
    for (const index of targets) {
      const geometry = pages[index];
      if (!geometry) continue;
      const crop = cropRectForPage(geometry, settings, index + 1);
      if (!crop.ok) {
        pageError = crop.message;
        break;
      }
    }
  }
  const settingsError = marginError ?? pageError;
  const firstIndex = targets[0];
  const firstPage = firstIndex === undefined ? undefined : pages?.[firstIndex];
  const firstSize = firstPage ? visualSize(firstPage) : null;
  const firstCrop =
    firstPage && firstIndex !== undefined
      ? cropRectForPage(firstPage, settings, firstIndex + 1)
      : null;
  const canRun = !blockReason && !busy && !settingsError && targets.length > 0;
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
      title="Crop pages"
      onClose={close}
      className="extract-dialog compress-dialog page-tool-dialog"
    >
      <LocalPrivacyNote id={ID} />
      <form
        className="page-tool-form"
        onSubmit={(event) => {
          event.preventDefault();
          if (canRun) void run.start(settings);
        }}
      >
        <fieldset className="page-tool-choice" disabled={busy}>
          <legend>Margins to remove</legend>
          <div className="page-tool-segmented" role="group" aria-label="Unit">
            {(['mm', 'pt'] as const).map((option) => (
              <label key={option}>
                <input
                  type="radio"
                  name={`${ID}-unit`}
                  checked={unit === option}
                  onChange={() => {
                    invalidate();
                    setMargins((current) => ({
                      top: convert(current.top, unit, option),
                      right: convert(current.right, unit, option),
                      bottom: convert(current.bottom, unit, option),
                      left: convert(current.left, unit, option),
                    }));
                    setUnit(option);
                  }}
                />
                {option === 'mm' ? 'Millimetres' : 'Points'}
              </label>
            ))}
          </div>
          <div className="page-tool-grid page-tool-grid-4">
            {MARGIN_SIDES.map((side) => (
              <div className="page-tool-field" key={side}>
                <label htmlFor={`${ID}-${side}`}>
                  {SIDE_LABEL[side]} ({unit})
                </label>
                <input
                  id={`${ID}-${side}`}
                  type="number"
                  inputMode="decimal"
                  min={0}
                  step="any"
                  value={margins[side]}
                  onChange={(event) => {
                    invalidate();
                    setMargins((current) => ({
                      ...current,
                      [side]: event.target.value,
                    }));
                  }}
                />
              </div>
            ))}
          </div>
          <p className="extract-dialog-hint">
            Measured from the visible edges as the page is shown, including
            rotated pages. The full page content is kept and can be uncropped
            later.
          </p>
        </fieldset>
        <PageScopeField
          id={ID}
          scope={scope}
          pageCount={pages ? pages.length : null}
          disabled={busy}
          onChange={(next) => {
            invalidate();
            setScope(next);
          }}
        />
        {firstSize && firstIndex !== undefined ? (
          <CropPreview
            pageNumber={firstIndex + 1}
            width={firstSize.width}
            height={firstSize.height}
            visible={firstCrop?.ok ? firstCrop.visual : null}
          />
        ) : null}
        {blockReason ? (
          <p className="extract-dialog-error" role="alert">
            {blockReason}
          </p>
        ) : settingsError ? (
          <p className="extract-dialog-error" role="alert">
            {settingsError}
          </p>
        ) : null}
        <div aria-live="polite" aria-atomic="true" aria-busy={busy}>
          <SnapshotNotice state={snapshot.state} />
          {busy ? (
            <p className="compression-progress" role="status">
              <span className="export-status-dot" aria-hidden="true" />
              Cropping in your browser…
            </p>
          ) : null}
          {state.status === 'error' ? (
            <p className="extract-dialog-error" role="alert">
              {state.message}
            </p>
          ) : null}
          {state.status === 'success' ? (
            <p className="page-tool-success" role="status">
              Cropped {state.metadata.croppedPages}{' '}
              {state.metadata.croppedPages === 1 ? 'page' : 'pages'}.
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
              {busy ? 'Working…' : 'Crop pages'}
            </button>
          )}
        </div>
      </form>
    </PdfToolDialog>
  );
}
