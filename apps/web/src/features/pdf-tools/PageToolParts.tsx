import type { PageScope } from './model/pageScope';
import { resolvePageScope } from './model/pageScope';
import type { WorkspaceSnapshotState } from './useWorkspaceSnapshot';

/** Shown at the top of every browser-only page tool (aria-describedby target). */
export function LocalPrivacyNote({ id }: { readonly id: string }) {
  return (
    <div id={`${id}-privacy`} className="compression-privacy">
      <p>Runs entirely in your browser. Your PDF is never uploaded.</p>
      <p>
        Creates a separate PDF from the current workspace, including your
        annotations, form values, redactions and watermark.
      </p>
    </div>
  );
}

export function PageScopeField({
  id,
  scope,
  pageCount,
  disabled,
  onChange,
}: {
  readonly id: string;
  readonly scope: PageScope;
  /** Null until the workspace has been read. */
  readonly pageCount: number | null;
  readonly disabled?: boolean;
  readonly onChange: (scope: PageScope) => void;
}) {
  const expression = scope.kind === 'range' ? scope.expression : '';
  const resolved =
    pageCount === null ? null : resolvePageScope(scope, pageCount);
  const invalid = scope.kind === 'range' && resolved !== null && !resolved.ok;
  return (
    <fieldset className="page-tool-choice" disabled={disabled}>
      <legend>Pages</legend>
      <div className="page-tool-segmented">
        <label>
          <input
            type="radio"
            name={`${id}-scope`}
            checked={scope.kind === 'all'}
            onChange={() => onChange({ kind: 'all' })}
          />
          All pages
        </label>
        <label>
          <input
            type="radio"
            name={`${id}-scope`}
            checked={scope.kind === 'range'}
            onChange={() => onChange({ kind: 'range', expression })}
          />
          Page range
        </label>
      </div>
      {scope.kind === 'range' ? (
        <div className="page-tool-field">
          <label htmlFor={`${id}-range`}>Pages to change</label>
          <input
            id={`${id}-range`}
            value={expression}
            placeholder="e.g. 1-3, 5"
            aria-invalid={invalid ? 'true' : 'false'}
            aria-describedby={`${id}-range-hint`}
            onChange={(event) =>
              onChange({ kind: 'range', expression: event.target.value })
            }
          />
        </div>
      ) : null}
      <p id={`${id}-range-hint`} className="extract-dialog-hint">
        {resolved === null
          ? 'Reading the current PDF…'
          : resolved.ok
            ? `${resolved.indexes.length} of ${pageCount} ${pageCount === 1 ? 'page' : 'pages'} · workspace order`
            : resolved.message}
      </p>
    </fieldset>
  );
}

/** Loading or failure of the on-open workspace read. */
export function SnapshotNotice<T>({
  state,
}: {
  readonly state: WorkspaceSnapshotState<T>;
}) {
  if (state.status === 'loading')
    return (
      <p className="compression-progress" role="status">
        <span className="export-status-dot" aria-hidden="true" />
        Reading the current PDF in your browser…
      </p>
    );
  if (state.status === 'error')
    return (
      <p className="extract-dialog-error" role="alert">
        {state.message}
      </p>
    );
  return null;
}
