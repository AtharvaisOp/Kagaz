import { useContext } from 'react';
import { LocalOcrContext } from './localOcrContext';

export function LocalOcrStatusChip() {
  const controller = useContext(LocalOcrContext);
  if (!controller) return null;
  const { status, enabled, setEnabled } = controller;
  const busy = status.phase === 'starting' || status.phase === 'running';
  const label = !enabled
    ? 'Auto OCR off'
    : status.phase === 'starting'
      ? 'OCR starting…'
      : status.phase === 'running'
        ? `OCR ${status.done}/${status.total}`
        : status.phase === 'done' && status.recognized > 0
          ? `OCR · ${status.recognized} ${status.recognized === 1 ? 'page' : 'pages'}`
          : status.phase === 'error'
            ? 'OCR unavailable'
            : 'Auto OCR';
  return (
    <button
      type="button"
      className="toolbar-button local-ocr-chip"
      aria-pressed={enabled}
      data-busy={busy || undefined}
      title={
        enabled
          ? 'Scanned pages are recognized automatically in your browser so their text can be selected, highlighted, searched and exported. Nothing is uploaded. Click to turn off.'
          : 'Turn on automatic in-browser text recognition for scanned pages.'
      }
      onClick={() => setEnabled(!enabled)}
    >
      <span className="local-ocr-dot" aria-hidden="true" />
      <span role="status" aria-live="polite">
        <span className="sr-only">Browser text recognition: </span>
        {label}
      </span>
    </button>
  );
}
