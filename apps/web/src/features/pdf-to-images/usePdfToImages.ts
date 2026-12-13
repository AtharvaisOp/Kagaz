import { useCallback, useEffect, useRef, useState } from 'react';
import { downloadBlob } from '../../lib/pdf-export/downloadPdf';
import type { PdfExportController } from '../pdf-workspace/hooks/usePdfExport';
import { friendlyExportError } from '../pdf-workspace/hooks/usePdfExport';
import { imageBaseName, type PdfToImagesOptions } from './imagePlan';
import {
  PdfToImagesError,
  renderPdfToImages,
  type PdfImagesResult,
} from './renderPdfToImages';

export type PdfToImagesState =
  | { readonly status: 'idle' | 'preparing' | 'cancelled' }
  | {
      readonly status: 'rendering';
      readonly current: number;
      readonly total: number;
    }
  | { readonly status: 'error'; readonly message: string }
  | {
      readonly status: 'success';
      readonly fileName: string;
      readonly imageCount: number;
      readonly bytes: number;
      readonly downscaledPages: readonly number[];
    };

export function describePdfToImagesError(error: unknown): string {
  if (error instanceof PdfToImagesError) return error.message;
  if (error instanceof Error && error.name === 'ZipLimitError')
    return `${error.message} Choose fewer pages or a lower resolution.`;
  return friendlyExportError(error);
}

export function usePdfToImages(
  prepareWorkspace: PdfExportController['prepareWorkspace'],
) {
  const [state, setState] = useState<PdfToImagesState>({ status: 'idle' });
  const active = useRef<AbortController | null>(null);
  const result = useRef<PdfImagesResult | null>(null);

  const cancel = useCallback(() => {
    active.current?.abort();
    active.current = null;
    result.current = null;
    setState({ status: 'cancelled' });
  }, []);

  const reset = useCallback(() => {
    if (active.current) return;
    result.current = null;
    setState({ status: 'idle' });
  }, []);

  const start = async (options: PdfToImagesOptions) => {
    if (active.current) return;
    const controller = new AbortController();
    active.current = controller;
    result.current = null;
    setState({ status: 'preparing' });
    try {
      const prepared = await prepareWorkspace(controller.signal);
      controller.signal.throwIfAborted();
      const rendered = await renderPdfToImages(
        prepared.bytes,
        imageBaseName(prepared.fileName),
        options,
        controller.signal,
        ({ current, total }) => {
          if (!controller.signal.aborted)
            setState({ status: 'rendering', current, total });
        },
      );
      if (controller.signal.aborted) return;
      result.current = rendered;
      setState({
        status: 'success',
        fileName: rendered.fileName,
        imageCount: rendered.imageCount,
        bytes: rendered.blob.size,
        downscaledPages: rendered.downscaledPages,
      });
    } catch (error) {
      if (!controller.signal.aborted)
        setState({ status: 'error', message: describePdfToImagesError(error) });
    } finally {
      if (active.current === controller) active.current = null;
    }
  };

  const download = () => {
    if (result.current)
      downloadBlob(result.current.blob, result.current.fileName);
  };

  useEffect(
    () => () => {
      active.current?.abort();
      result.current = null;
    },
    [],
  );

  return { state, start, cancel, reset, download };
}
