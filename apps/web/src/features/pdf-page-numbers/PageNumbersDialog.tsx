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
import type { DerivativeToolProps } from '../pdf-tools/types';
import {
  derivativeFileName,
  useWorkspaceSnapshot,
} from '../pdf-tools/useWorkspaceSnapshot';
import {
  BATES_DIGIT_LIMITS,
  DEFAULT_PAGE_NUMBER_SETTINGS,
  FONT_SIZE_LIMITS,
  MARGIN_LIMITS,
  NUMBER_TEMPLATES,
  stampTexts,
  validatePageNumberSettings,
  type HorizontalSlot,
  type NumberTemplateId,
  type PageNumberSettings,
  type VerticalSlot,
} from './model/pageNumberSettings';

const ID = 'page-numbers';
const VERTICAL: readonly VerticalSlot[] = ['top', 'bottom'];
const HORIZONTAL: readonly HorizontalSlot[] = ['left', 'center', 'right'];

interface FormState {
  readonly mode: 'page' | 'bates';
  readonly templateId: NumberTemplateId;
  readonly startNumber: string;
  readonly batesPrefix: string;
  readonly batesDigits: string;
  readonly batesStart: string;
  readonly vertical: VerticalSlot;
  readonly horizontal: HorizontalSlot;
  readonly scope: PageScope;
  readonly headerText: string;
  readonly footerText: string;
  readonly fontSize: string;
  readonly margin: string;
}

const INITIAL_FORM: FormState = {
  mode: 'page',
  templateId: 'page-n-of-total',
  startNumber: '1',
  batesPrefix: 'DOC-',
  batesDigits: '6',
  batesStart: '1',
  vertical: DEFAULT_PAGE_NUMBER_SETTINGS.position.vertical,
  horizontal: DEFAULT_PAGE_NUMBER_SETTINGS.position.horizontal,
  scope: { kind: 'all' },
  headerText: '',
  footerText: '',
  fontSize: String(DEFAULT_PAGE_NUMBER_SETTINGS.fontSize),
  margin: String(DEFAULT_PAGE_NUMBER_SETTINGS.margin),
};

function toSettings(form: FormState): PageNumberSettings {
  return {
    numbering:
      form.mode === 'bates'
        ? {
            kind: 'bates',
            prefix: form.batesPrefix,
            digits: numberFrom(form.batesDigits),
            start: numberFrom(form.batesStart),
          }
        : {
            kind: 'page',
            templateId: form.templateId,
            startNumber: numberFrom(form.startNumber),
          },
    position: { vertical: form.vertical, horizontal: form.horizontal },
    scope: form.scope,
    headerText: form.headerText,
    footerText: form.footerText,
    fontSize: numberFrom(form.fontSize),
    margin: numberFrom(form.margin),
  };
}

const positionLabel = (vertical: VerticalSlot, horizontal: HorizontalSlot) =>
  `${vertical === 'top' ? 'Top' : 'Bottom'} ${horizontal}`;

async function inspectPageCount(bytes: Uint8Array): Promise<number> {
  const model = await import('./model/applyPageNumbers');
  return model.inspectPageCount(bytes);
}

export function PageNumbersDialog({
  prepareWorkspace,
  blockReason,
  onClose,
  onOpenInWorkspace,
}: DerivativeToolProps) {
  const [form, setForm] = useState<FormState>(INITIAL_FORM);
  const snapshot = useWorkspaceSnapshot(
    prepareWorkspace,
    blockReason,
    inspectPageCount,
  );
  const run = useDerivative<PageNumberSettings, { stampedPages: number }>(
    async (settings, signal) => {
      const source = await snapshot.source(signal);
      signal.throwIfAborted();
      const { applyPageNumbers } = await import('./model/applyPageNumbers');
      const result = await applyPageNumbers(source.bytes, settings, signal);
      return {
        bytes: result.bytes,
        metadata: { stampedPages: result.stampedPages },
        fileName: derivativeFileName(source.fileName, 'numbered'),
      };
    },
  );
  const state = run.state;
  const busy = state.status === 'preparing' || state.status === 'processing';
  const pageCount =
    snapshot.state.status === 'ready' ? snapshot.state.info : null;
  const settings = toSettings(form);
  const settingsError = validatePageNumberSettings(settings);
  const scope =
    pageCount === null ? null : resolvePageScope(form.scope, pageCount);
  const sample =
    !settingsError && scope?.ok && scope.indexes.length > 0
      ? stampTexts(settings, 0, scope.indexes.length)
      : null;
  const canRun =
    !blockReason && !busy && !settingsError && scope !== null && scope.ok;
  const update = (patch: Partial<FormState>) => {
    if (state.status === 'success' || state.status === 'error') run.reset();
    setForm((current) => ({ ...current, ...patch }));
  };
  const close = () => {
    run.cancel();
    onClose();
  };
  return (
    <PdfToolDialog
      id={ID}
      title="Page numbers & header/footer"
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
          <legend>Numbering</legend>
          <div className="page-tool-segmented">
            <label>
              <input
                type="radio"
                name={`${ID}-mode`}
                checked={form.mode === 'page'}
                onChange={() => update({ mode: 'page' })}
              />
              Page numbers
            </label>
            <label>
              <input
                type="radio"
                name={`${ID}-mode`}
                checked={form.mode === 'bates'}
                onChange={() => update({ mode: 'bates' })}
              />
              Bates numbering
            </label>
          </div>
          {form.mode === 'page' ? (
            <div className="page-tool-grid">
              <div className="page-tool-field">
                <label htmlFor={`${ID}-format`}>Format</label>
                <select
                  id={`${ID}-format`}
                  value={form.templateId}
                  onChange={(event) => {
                    const match = NUMBER_TEMPLATES.find(
                      (entry) => entry.id === event.target.value,
                    );
                    if (match) update({ templateId: match.id });
                  }}
                >
                  {NUMBER_TEMPLATES.map((entry) => (
                    <option key={entry.id} value={entry.id}>
                      {entry.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="page-tool-field">
                <label htmlFor={`${ID}-start`}>Start at</label>
                <input
                  id={`${ID}-start`}
                  type="number"
                  inputMode="numeric"
                  min={0}
                  step={1}
                  value={form.startNumber}
                  onChange={(event) =>
                    update({ startNumber: event.target.value })
                  }
                />
              </div>
            </div>
          ) : (
            <div className="page-tool-grid page-tool-grid-3">
              <div className="page-tool-field">
                <label htmlFor={`${ID}-bates-prefix`}>Prefix</label>
                <input
                  id={`${ID}-bates-prefix`}
                  value={form.batesPrefix}
                  onChange={(event) =>
                    update({ batesPrefix: event.target.value })
                  }
                />
              </div>
              <div className="page-tool-field">
                <label htmlFor={`${ID}-bates-digits`}>Digits</label>
                <input
                  id={`${ID}-bates-digits`}
                  type="number"
                  inputMode="numeric"
                  min={BATES_DIGIT_LIMITS.min}
                  max={BATES_DIGIT_LIMITS.max}
                  step={1}
                  value={form.batesDigits}
                  onChange={(event) =>
                    update({ batesDigits: event.target.value })
                  }
                />
              </div>
              <div className="page-tool-field">
                <label htmlFor={`${ID}-bates-start`}>Start at</label>
                <input
                  id={`${ID}-bates-start`}
                  type="number"
                  inputMode="numeric"
                  min={0}
                  step={1}
                  value={form.batesStart}
                  onChange={(event) =>
                    update({ batesStart: event.target.value })
                  }
                />
              </div>
            </div>
          )}
        </fieldset>
        <fieldset className="page-tool-choice" disabled={busy}>
          <legend>Number position</legend>
          <div className="page-tool-position">
            {VERTICAL.map((vertical) =>
              HORIZONTAL.map((horizontal) => (
                <label
                  key={`${vertical}-${horizontal}`}
                  className="page-tool-position-option"
                  data-vertical={vertical}
                  data-horizontal={horizontal}
                >
                  <input
                    type="radio"
                    name={`${ID}-position`}
                    aria-label={positionLabel(vertical, horizontal)}
                    checked={
                      form.vertical === vertical &&
                      form.horizontal === horizontal
                    }
                    onChange={() => update({ vertical, horizontal })}
                  />
                  <span aria-hidden="true" />
                </label>
              )),
            )}
          </div>
        </fieldset>
        <PageScopeField
          id={ID}
          scope={form.scope}
          pageCount={pageCount}
          disabled={busy}
          onChange={(next) => update({ scope: next })}
        />
        <fieldset className="page-tool-choice" disabled={busy}>
          <legend>Header & footer</legend>
          <div className="page-tool-grid">
            <div className="page-tool-field">
              <label htmlFor={`${ID}-header`}>Header (top centre)</label>
              <input
                id={`${ID}-header`}
                value={form.headerText}
                placeholder="Optional"
                onChange={(event) => update({ headerText: event.target.value })}
              />
            </div>
            <div className="page-tool-field">
              <label htmlFor={`${ID}-footer`}>Footer (bottom centre)</label>
              <input
                id={`${ID}-footer`}
                value={form.footerText}
                placeholder="Optional"
                onChange={(event) => update({ footerText: event.target.value })}
              />
            </div>
            <div className="page-tool-field">
              <label htmlFor={`${ID}-font-size`}>Font size (pt)</label>
              <input
                id={`${ID}-font-size`}
                type="number"
                inputMode="decimal"
                min={FONT_SIZE_LIMITS.min}
                max={FONT_SIZE_LIMITS.max}
                value={form.fontSize}
                onChange={(event) => update({ fontSize: event.target.value })}
              />
            </div>
            <div className="page-tool-field">
              <label htmlFor={`${ID}-margin`}>Margin (pt)</label>
              <input
                id={`${ID}-margin`}
                type="number"
                inputMode="decimal"
                min={MARGIN_LIMITS.min}
                max={MARGIN_LIMITS.max}
                value={form.margin}
                onChange={(event) => update({ margin: event.target.value })}
              />
            </div>
          </div>
          <p className="extract-dialog-hint">
            Header and footer may use {'{n}'} and {'{total}'}. Helvetica
            supports Western European characters.
          </p>
        </fieldset>
        {sample ? (
          <p className="page-tool-sample">
            <span>First page</span>
            <strong>{sample.number}</strong>
          </p>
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
              Adding numbers in your browser…
            </p>
          ) : null}
          {state.status === 'error' ? (
            <p className="extract-dialog-error" role="alert">
              {state.message}
            </p>
          ) : null}
          {state.status === 'success' ? (
            <p className="page-tool-success" role="status">
              Numbered {state.metadata.stampedPages}{' '}
              {state.metadata.stampedPages === 1 ? 'page' : 'pages'}.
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
              {busy ? 'Working…' : 'Add numbers'}
            </button>
          )}
        </div>
      </form>
    </PdfToolDialog>
  );
}
