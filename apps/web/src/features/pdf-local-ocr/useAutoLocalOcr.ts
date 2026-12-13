import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { WorkspacePage } from '../pdf-workspace/model/types';
import type { SourceDocumentRegistry } from '../pdf-workspace/runtime/sourceDocumentRegistry';
import { LocalOcrStore, localOcrKey } from './model/localOcrStore';
import { recognizePage } from './runtime/recognizePage';
import {
  createTesseractEngine,
  type RecognitionEngine,
} from './runtime/tesseractEngine';

export type LocalOcrStatus =
  | { readonly phase: 'off' | 'idle' }
  | { readonly phase: 'starting'; readonly total: number }
  | {
      readonly phase: 'running';
      readonly done: number;
      readonly total: number;
    }
  | { readonly phase: 'done'; readonly recognized: number }
  | { readonly phase: 'error' };

export interface LocalOcrController {
  readonly store: LocalOcrStore;
  readonly status: LocalOcrStatus;
  readonly enabled: boolean;
  readonly setEnabled: (enabled: boolean) => void;
}

const PREFERENCE_KEY = 'kagaz.autoLocalOcr';
/** Let the first pages paint before recognition competes for the CPU. */
const START_DELAY_MS = 700;
/** The Tesseract worker holds ~100 MB; release it once the queue is empty. */
const ENGINE_IDLE_MS = 45_000;
/** Cap progress re-renders while text pages are being skipped quickly. */
const PROGRESS_INTERVAL_MS = 250;

function readPreference(): boolean {
  try {
    return window.localStorage.getItem(PREFERENCE_KEY) !== 'off';
  } catch {
    return true;
  }
}

interface SourcePage {
  readonly sourceDocumentId: string;
  readonly sourcePageIndex: number;
}

/** Unique source pages in workspace order; duplicates are recognized once. */
export function uniqueSourcePages(
  pages: readonly WorkspacePage[],
): readonly SourcePage[] {
  const seen = new Set<string>();
  const result: SourcePage[] = [];
  for (const page of pages) {
    const key = localOcrKey(page.sourceDocumentId, page.sourcePageIndex);
    if (seen.has(key)) continue;
    seen.add(key);
    result.push({
      sourceDocumentId: page.sourceDocumentId,
      sourcePageIndex: page.sourcePageIndex,
    });
  }
  return result;
}

/**
 * Automatically recognizes scanned pages in the browser as soon as PDFs are
 * opened. Nothing is uploaded: rendering, recognition and results all stay
 * on the device, and the server OCR tool remains an explicit option.
 */
export function useAutoLocalOcr(
  pages: readonly WorkspacePage[],
  registry: SourceDocumentRegistry,
  createEngine: () => Promise<RecognitionEngine> = createTesseractEngine,
): LocalOcrController {
  const [store] = useState(() => new LocalOcrStore());
  const [enabled, setEnabledState] = useState(readPreference);
  const [status, setStatus] = useState<LocalOcrStatus>({ phase: 'idle' });
  const engine = useRef<Promise<RecognitionEngine> | null>(null);
  const idleTimer = useRef<number | null>(null);
  const sourcePages = useMemo(() => uniqueSourcePages(pages), [pages]);
  const sourcePagesRef = useRef(sourcePages);
  // Declared before the scheduling effect, so it runs first on each commit.
  useEffect(() => {
    sourcePagesRef.current = sourcePages;
  }, [sourcePages]);
  // Reordering or rotating pages must not restart recognition.
  const signature = useMemo(
    () =>
      sourcePages
        .map((page) => localOcrKey(page.sourceDocumentId, page.sourcePageIndex))
        .sort()
        .join('|'),
    [sourcePages],
  );

  const releaseEngine = useCallback(() => {
    if (idleTimer.current !== null) window.clearTimeout(idleTimer.current);
    idleTimer.current = null;
    const current = engine.current;
    engine.current = null;
    void current?.then((instance) => instance.terminate()).catch(() => {});
  }, []);

  const setEnabled = useCallback(
    (next: boolean) => {
      setEnabledState(next);
      try {
        window.localStorage.setItem(PREFERENCE_KEY, next ? 'on' : 'off');
      } catch {
        /* The preference is a convenience; recognition still respects state. */
      }
      if (!next) releaseEngine();
    },
    [releaseEngine],
  );

  useEffect(() => {
    store.retainSources(
      new Set(sourcePagesRef.current.map((page) => page.sourceDocumentId)),
    );
    if (!enabled) return;
    const pending = sourcePagesRef.current.filter(
      (page) => !store.get(page.sourceDocumentId, page.sourcePageIndex),
    );
    if (pending.length === 0) return;
    const controller = new AbortController();
    if (idleTimer.current !== null) window.clearTimeout(idleTimer.current);
    idleTimer.current = null;
    const run = async () => {
      setStatus({ phase: 'starting', total: pending.length });
      await new Promise((resolve) =>
        window.setTimeout(resolve, START_DELAY_MS),
      );
      controller.signal.throwIfAborted();
      let done = 0,
        recognized = 0,
        failures = 0,
        lastProgressAt = 0;
      for (const page of pending) {
        controller.signal.throwIfAborted();
        const document = registry.getDocument(page.sourceDocumentId);
        if (!document) continue;
        try {
          const result = await recognizePage(
            document,
            page.sourcePageIndex,
            () => (engine.current ??= createEngine()),
            controller.signal,
          );
          store.set(page.sourceDocumentId, page.sourcePageIndex, result);
          if (result.status === 'recognized') {
            recognized += 1;
            lastProgressAt = 0;
          }
        } catch (error) {
          if (controller.signal.aborted) throw error;
          failures += 1;
          lastProgressAt = 0;
          store.set(page.sourceDocumentId, page.sourcePageIndex, {
            status: 'failed',
          });
          // A broken engine (e.g. blocked asset) fails every page; stop early.
          if (failures >= 3 && recognized === 0) {
            releaseEngine();
            setStatus({ phase: 'error' });
            return;
          }
        }
        done += 1;
        // Text pages are checked in milliseconds; reporting each one would
        // re-render the whole workspace hundreds of times on a long PDF.
        const now = performance.now();
        if (now - lastProgressAt >= PROGRESS_INTERVAL_MS) {
          lastProgressAt = now;
          setStatus({ phase: 'running', done, total: pending.length });
        }
      }
      setStatus({ phase: 'done', recognized });
      idleTimer.current = window.setTimeout(releaseEngine, ENGINE_IDLE_MS);
    };
    void run().catch(() => {});
    return () => controller.abort();
  }, [createEngine, enabled, registry, releaseEngine, signature, store]);

  useEffect(() => releaseEngine, [releaseEngine]);

  return {
    store,
    status: enabled ? status : { phase: 'off' },
    enabled,
    setEnabled,
  };
}
