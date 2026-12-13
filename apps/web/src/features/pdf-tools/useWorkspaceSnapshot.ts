import { useEffect, useRef, useState } from 'react';
import { HeavyPdfError } from '../pdf-heavy-tools/uploadHeavyPdf';
import type { PdfExportController } from '../pdf-workspace/hooks/usePdfExport';
import { friendlyExportError } from '../pdf-workspace/hooks/usePdfExport';

export type WorkspaceSnapshotState<T> =
  | { readonly status: 'waiting' }
  | { readonly status: 'loading' }
  | { readonly status: 'ready'; readonly info: T }
  | { readonly status: 'error'; readonly message: string };

export interface PreparedWorkspace {
  readonly bytes: Uint8Array;
  readonly fileName: string;
}

/**
 * Prepares the flattened workspace PDF once when a page tool opens, so the
 * dialog can show real page counts, sizes or metadata. The bytes are kept in
 * a ref (not React state) and reused by the run, avoiding a second export.
 *
 * `inspect` must be a stable, module-level function.
 */
export function useWorkspaceSnapshot<T>(
  prepareWorkspace: PdfExportController['prepareWorkspace'],
  blockReason: string | null,
  inspect: (bytes: Uint8Array) => Promise<T>,
) {
  // Each result remembers which export function produced it, so a changed
  // workspace (new prepareWorkspace) reads as loading until it is re-read.
  const [result, setResult] = useState<{
    readonly from: PdfExportController['prepareWorkspace'];
    readonly state: Exclude<
      WorkspaceSnapshotState<T>,
      { readonly status: 'waiting' | 'loading' }
    >;
  } | null>(null);
  const prepared = useRef<PreparedWorkspace | null>(null);
  const blocked = Boolean(blockReason);
  useEffect(() => {
    if (blocked) return;
    const controller = new AbortController();
    prepared.current = null;
    void (async () => {
      try {
        const output = await prepareWorkspace(controller.signal);
        controller.signal.throwIfAborted();
        const info = await inspect(output.bytes);
        controller.signal.throwIfAborted();
        prepared.current = output;
        setResult({
          from: prepareWorkspace,
          state: { status: 'ready', info },
        });
      } catch (error) {
        if (controller.signal.aborted) return;
        setResult({
          from: prepareWorkspace,
          state: {
            status: 'error',
            message:
              error instanceof HeavyPdfError
                ? error.message
                : friendlyExportError(error),
          },
        });
      }
    })();
    return () => controller.abort();
  }, [blocked, inspect, prepareWorkspace]);
  useEffect(
    () => () => {
      prepared.current = null;
    },
    [],
  );
  const state: WorkspaceSnapshotState<T> = blocked
    ? { status: 'waiting' }
    : result?.from === prepareWorkspace
      ? result.state
      : { status: 'loading' };

  /** The prepared PDF, exporting again only if the snapshot is unavailable. */
  const source = async (signal: AbortSignal): Promise<PreparedWorkspace> =>
    prepared.current ?? (await prepareWorkspace(signal));

  return { state, source };
}

/** "report.pdf" → "report-numbered.pdf". */
export function derivativeFileName(fileName: string, suffix: string): string {
  return /\.pdf$/i.test(fileName)
    ? fileName.replace(/\.pdf$/i, `-${suffix}.pdf`)
    : `${fileName}-${suffix}.pdf`;
}
