import { createContext, useContext, useSyncExternalStore } from 'react';
import type { OcrPageText } from './model/ocrText';
import type { LocalOcrController } from './useAutoLocalOcr';

export const LocalOcrContext = createContext<LocalOcrController | null>(null);

export function useLocalOcr(): LocalOcrController | null {
  return useContext(LocalOcrContext);
}

const noop = () => () => {};

/** Recognized words for one source page; re-renders only on store changes. */
export function useLocalOcrPageText(
  sourceDocumentId: string,
  sourcePageIndex: number,
): OcrPageText | null {
  const controller = useContext(LocalOcrContext);
  return useSyncExternalStore(controller?.store.subscribe ?? noop, () =>
    controller
      ? controller.store.getText(sourceDocumentId, sourcePageIndex)
      : null,
  );
}
