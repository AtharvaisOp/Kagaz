import type { OcrPageText } from './ocrText';

/** Per source page: why it has (or has no) local OCR text. */
export type LocalOcrPageState =
  | { readonly status: 'has-text' }
  | { readonly status: 'recognized'; readonly text: OcrPageText }
  | { readonly status: 'failed' };

export function localOcrKey(
  sourceDocumentId: string,
  sourcePageIndex: number,
): string {
  return `${sourceDocumentId}#${sourcePageIndex}`;
}

/**
 * Results live outside React state: words can be numerous, and every page
 * subscribes only to its own entry through useSyncExternalStore.
 */
export class LocalOcrStore {
  private readonly pages = new Map<string, LocalOcrPageState>();
  private readonly listeners = new Set<() => void>();
  private revision = 0;

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  readonly getRevision = (): number => this.revision;

  get(sourceDocumentId: string, pageIndex: number): LocalOcrPageState | null {
    return this.pages.get(localOcrKey(sourceDocumentId, pageIndex)) ?? null;
  }

  /** Recognized text for a page, or null when the page has its own text. */
  getText(sourceDocumentId: string, pageIndex: number): OcrPageText | null {
    const entry = this.get(sourceDocumentId, pageIndex);
    return entry?.status === 'recognized' ? entry.text : null;
  }

  set(
    sourceDocumentId: string,
    pageIndex: number,
    state: LocalOcrPageState,
  ): void {
    const key = localOcrKey(sourceDocumentId, pageIndex);
    const previous = this.pages.get(key);
    this.pages.set(key, state);
    // Subscribers only read recognized text; marking a text page (or a
    // failure) changes nothing they can observe, so it must not re-render
    // every subscriber once per page of a long text PDF.
    if (previous?.status === 'recognized' || state.status === 'recognized')
      this.emit();
  }

  /** Drops results for sources no longer in the workspace. */
  retainSources(sourceDocumentIds: ReadonlySet<string>): void {
    let changed = false;
    for (const key of this.pages.keys()) {
      const source = key.slice(0, key.lastIndexOf('#'));
      if (!sourceDocumentIds.has(source)) {
        this.pages.delete(key);
        changed = true;
      }
    }
    if (changed) this.emit();
  }

  clear(): void {
    if (this.pages.size === 0) return;
    this.pages.clear();
    this.emit();
  }

  private emit(): void {
    this.revision += 1;
    for (const listener of this.listeners) listener();
  }
}
