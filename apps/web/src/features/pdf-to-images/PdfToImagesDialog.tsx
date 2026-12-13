import { useState } from 'react';
import { OptionSegments } from '../../components/OptionSegments';
import { DownloadIcon } from '../../components/icons';
import { PdfToolDialog } from '../pdf-heavy-tools/PdfToolDialog';
import type { DerivativeToolProps } from '../pdf-tools/types';
import {
  MAX_CANVAS_PIXELS,
  rangeSyntaxError,
  type ImageDpi,
  type ImageFormat,
  type PdfToImagesOptions,
} from './imagePlan';
import { usePdfToImages } from './usePdfToImages';

const QUALITY_OPTIONS = [
  { value: 70, label: 'Smaller', detail: '70%' },
  { value: 85, label: 'Balanced', detail: '85%' },
  { value: 95, label: 'Best', detail: '95%' },
] as const;
type QualityPercent = (typeof QUALITY_OPTIONS)[number]['value'];

function formatBytes(bytes: number): string {
  return bytes < 1024
    ? `${bytes} B`
    : bytes < 1024 * 1024
      ? `${(bytes / 1024).toFixed(1)} KiB`
      : `${(bytes / 1024 / 1024).toFixed(2)} MiB`;
}

export function PdfToImagesDialog({
  prepareWorkspace,
  blockReason,
  onClose,
}: DerivativeToolProps) {
  const [format, setFormat] = useState<ImageFormat>('jpeg');
  const [dpi, setDpi] = useState<ImageDpi>(150);
  const [quality, setQuality] = useState<QualityPercent>(85);
  const [range, setRange] = useState('');
  const conversion = usePdfToImages(prepareWorkspace);
  const state = conversion.state;
  const busy = state.status === 'preparing' || state.status === 'rendering';
  const rangeError = rangeSyntaxError(range);
  // Any change to the options makes a previous result stale.
  const update =
    <T,>(set: (value: T) => void) =>
    (value: T) => {
      set(value);
      conversion.reset();
    };
  const close = () => {
    conversion.cancel();
    onClose();
  };
  const options: PdfToImagesOptions = {
    format,
    dpi,
    quality: quality / 100,
    range,
  };
  const megapixels = MAX_CANVAS_PIXELS / (1024 * 1024);

  return (
    <PdfToolDialog id="pdf-to-images" title="PDF to images" onClose={close}>
      <div id="pdf-to-images-privacy" className="compression-privacy">
        <p>Pages are rendered to images entirely in your browser.</p>
        <p>
          The PDF and the images never leave this device. Annotations, form
          values and redactions are included exactly as they would download.
        </p>
      </div>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (!blockReason && !rangeError) void conversion.start(options);
        }}
      >
        <OptionSegments
          name="pdf-to-images-format"
          legend="Format"
          value={format}
          onChange={update(setFormat)}
          disabled={busy}
          options={[
            { value: 'jpeg', label: 'JPG', detail: 'Smaller files' },
            { value: 'png', label: 'PNG', detail: 'Lossless' },
          ]}
        />
        <OptionSegments
          name="pdf-to-images-dpi"
          legend="Resolution"
          value={dpi}
          onChange={update(setDpi)}
          disabled={busy}
          options={[
            { value: 72, label: '72 DPI', detail: 'Screen' },
            { value: 150, label: '150 DPI', detail: 'Standard' },
            { value: 300, label: '300 DPI', detail: 'Print' },
          ]}
        />
        {format === 'jpeg' ? (
          <OptionSegments
            name="pdf-to-images-quality"
            legend="JPG quality"
            value={quality}
            onChange={update(setQuality)}
            disabled={busy}
            options={QUALITY_OPTIONS}
          />
        ) : null}
        <div className="option-group">
          <label htmlFor="pdf-to-images-range">Pages</label>
          <input
            id="pdf-to-images-range"
            type="text"
            inputMode="numeric"
            autoComplete="off"
            spellCheck={false}
            placeholder="All pages"
            value={range}
            disabled={busy}
            aria-invalid={rangeError ? true : undefined}
            aria-describedby="pdf-to-images-range-hint"
            onChange={(event) => update(setRange)(event.target.value)}
          />
          <p
            id="pdf-to-images-range-hint"
            className={
              rangeError ? 'extract-dialog-error' : 'extract-dialog-hint'
            }
          >
            {rangeError ?? 'Leave empty for every page, or enter 1-3, 5.'}
          </p>
        </div>
        {blockReason ? (
          <p className="extract-dialog-error" role="alert">
            {blockReason}
          </p>
        ) : null}
        <div aria-live="polite" aria-atomic="true" aria-busy={busy}>
          {state.status === 'preparing' ? (
            <p className="compression-progress" role="status">
              <span className="export-status-dot" aria-hidden="true" />
              Preparing the current PDF in your browser…
            </p>
          ) : null}
          {state.status === 'rendering' ? (
            <div className="tool-progress" role="status">
              <p className="compression-progress">
                <span className="export-status-dot" aria-hidden="true" />
                Rendering page {state.current} of {state.total}
              </p>
              <progress
                value={state.current - 1}
                max={state.total}
                aria-hidden="true"
              />
            </div>
          ) : null}
          {state.status === 'cancelled' ? (
            <p className="compression-copy">
              Conversion cancelled. Your workspace is intact.
            </p>
          ) : null}
          {state.status === 'error' ? (
            <p className="extract-dialog-error" role="alert">
              {state.message}
            </p>
          ) : null}
          {state.status === 'success' ? (
            <div className="compression-result">
              <dl>
                <div>
                  <dt>Images</dt>
                  <dd>{state.imageCount}</dd>
                </div>
                <div>
                  <dt>{state.imageCount > 1 ? 'ZIP size' : 'File size'}</dt>
                  <dd>{formatBytes(state.bytes)}</dd>
                </div>
              </dl>
              <p className="tool-result-name">{state.fileName}</p>
              {state.downscaledPages.length > 0 ? (
                <p>
                  {state.downscaledPages.length === 1 ? 'Page' : 'Pages'}{' '}
                  {state.downscaledPages.join(', ')}{' '}
                  {state.downscaledPages.length === 1 ? 'was' : 'were'} rendered
                  below {dpi} DPI to stay within the {megapixels}-megapixel
                  browser canvas limit.
                </p>
              ) : null}
            </div>
          ) : null}
        </div>
        <p className="compression-copy">
          One page downloads as a single image; several pages download as a ZIP
          archive.
        </p>
        <div className="extract-dialog-actions">
          <button
            type="button"
            className="text-button"
            onClick={busy ? conversion.cancel : close}
          >
            {busy ? 'Cancel' : 'Close'}
          </button>
          {state.status === 'success' ? (
            <button
              type="button"
              className="primary-button"
              onClick={conversion.download}
            >
              <DownloadIcon className="size-4" />
              {state.imageCount > 1 ? 'Download ZIP' : 'Download image'}
            </button>
          ) : (
            <button
              type="submit"
              className="primary-button"
              disabled={busy || Boolean(blockReason) || Boolean(rangeError)}
            >
              {busy
                ? 'Working…'
                : state.status === 'error' || state.status === 'cancelled'
                  ? 'Try again'
                  : 'Convert'}
            </button>
          )}
        </div>
      </form>
    </PdfToolDialog>
  );
}
