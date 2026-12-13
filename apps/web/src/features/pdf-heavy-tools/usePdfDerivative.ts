import { useCallback, useEffect, useRef, useState } from 'react';
import { downloadPdf } from '../../lib/pdf-export/downloadPdf';
import type { PdfExportController } from '../pdf-workspace/hooks/usePdfExport';
import { friendlyExportError } from '../pdf-workspace/hooks/usePdfExport';
import { HeavyPdfError } from './uploadHeavyPdf';

export type DerivativeState<M> =
  | { readonly status: 'idle' | 'preparing' | 'processing' | 'cancelled' }
  | { readonly status: 'error'; readonly message: string }
  | { readonly status: 'success'; readonly metadata: M };

export interface DerivativeResult {
  readonly bytes: Uint8Array;
  readonly fileName: string;
}

/** Wrap result bytes as a PDF File so the workspace loader can consume them. */
export function derivativeFile(result: DerivativeResult): File {
  // slice() yields an ArrayBuffer-backed copy, which is a valid BlobPart.
  return new File([result.bytes.slice()], result.fileName, {
    type: 'application/pdf',
  });
}

/**
 * Hands the held result to `open`. The hook drops its own reference only when
 * the workspace accepted the file, so a declined confirmation keeps Download
 * working and an accepted one leaves a single owner of the bytes.
 */
export function handOffDerivative(
  holder: { current: DerivativeResult | null },
  open: (file: File) => boolean,
): boolean {
  const current = holder.current;
  if (!current || !open(derivativeFile(current))) return false;
  if (holder.current === current) holder.current = null;
  return true;
}

export function usePdfDerivative<Selection, M>(
  prepareWorkspace: PdfExportController['prepareWorkspace'],
  upload: (
    bytes: Uint8Array,
    selection: Selection,
    signal: AbortSignal,
    onProcessing: () => void,
  ) => Promise<{ bytes: Uint8Array; metadata: M }>,
  suffix: string,
) {
  return useDerivative<Selection, M>(
    async (selection, signal, onProcessing) => {
      const generated = await prepareWorkspace(signal);
      signal.throwIfAborted();
      const response = await upload(
        generated.bytes,
        selection,
        signal,
        onProcessing,
      );
      return {
        ...response,
        fileName: generated.fileName.replace(/\.pdf$/i, `-${suffix}.pdf`),
      };
    },
  );
}

/** One lifecycle for workspace exports and separately selected document derivatives. */
export function useDerivative<Selection, M>(
  execute: (
    selection: Selection,
    signal: AbortSignal,
    onProcessing: () => void,
  ) => Promise<{
    bytes: Uint8Array;
    metadata: M;
    fileName: string;
  }>,
) {
  const [state, setState] = useState<DerivativeState<M>>({ status: 'idle' });
  const active = useRef<AbortController | null>(null);
  const result = useRef<DerivativeResult | null>(null);
  const cancel = useCallback(() => {
    active.current?.abort();
    active.current = null;
    result.current = null;
    setState({ status: 'cancelled' });
  }, []);
  const start = async (selection: Selection) => {
    if (active.current) return;
    const controller = new AbortController();
    active.current = controller;
    result.current = null;
    setState({ status: 'preparing' });
    try {
      const converted = await execute(selection, controller.signal, () => {
        if (!controller.signal.aborted) setState({ status: 'processing' });
      });
      if (controller.signal.aborted) return;
      result.current = {
        bytes: converted.bytes,
        fileName: converted.fileName,
      };
      setState({ status: 'success', metadata: converted.metadata });
    } catch (error) {
      if (!controller.signal.aborted)
        setState({
          status: 'error',
          message:
            error instanceof HeavyPdfError
              ? error.message
              : friendlyExportError(error),
        });
    } finally {
      if (active.current === controller) active.current = null;
    }
  };
  const download = () => {
    if (result.current)
      downloadPdf(result.current.bytes, result.current.fileName);
  };
  const openInWorkspace = (open: (file: File) => boolean) =>
    handOffDerivative(result, open);
  const reset = () => {
    cancel();
    setState({ status: 'idle' });
  };
  useEffect(
    () => () => {
      active.current?.abort();
      result.current = null;
    },
    [],
  );
  return { state, start, cancel, reset, download, openInWorkspace };
}
