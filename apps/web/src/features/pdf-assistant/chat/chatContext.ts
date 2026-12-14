import type { WorkspacePage } from '../../pdf-workspace/model/types';
import { RETRIEVAL_LIMITS, sourcePageKey } from '../retrieval/index';
import type { RetrievalResult } from '../retrieval/index';
import { REMOTE_CONTEXT_LIMITS } from '../retrieval/contextSharing';

/** A passage the chat can offer for sharing, with its current page number. */
export type ChatPassage = RetrievalResult & {
  readonly pageNumber: number;
  /** Always offered first: text selected in the PDF or the page being viewed. */
  readonly pinned?: 'selection' | 'current-page';
};

const encoder = new TextEncoder();

export function passageBytes(passage: Pick<ChatPassage, 'passageText'>) {
  return encoder.encode(passage.passageText).length;
}

/**
 * Turns text the user selected in the PDF into a passage on its page. The
 * text never leaves the browser unless the user then asks the AI.
 */
export function selectionPassage(
  selection: { readonly pageId: string; readonly text: string } | null,
  pages: readonly WorkspacePage[],
): ChatPassage | null {
  if (!selection) return null;
  const pageIndex = pages.findIndex((page) => page.id === selection.pageId);
  const page = pages[pageIndex];
  const text = selection.text
    .replace(/\s+/gu, ' ')
    .trim()
    .slice(0, RETRIEVAL_LIMITS.maxChunkCharacters);
  if (!page || !text) return null;
  return {
    id: `${page.id}:selection`,
    pageId: page.id,
    pageNumber: pageIndex + 1,
    sourcePageKey: sourcePageKey(page),
    provenance: 'source-pdf',
    chunkIndex: -1,
    excerpt: text.slice(0, RETRIEVAL_LIMITS.maxExcerptCharacters),
    passageText: text,
    matchReason: 'Text you selected in the PDF',
    matchedTerms: [],
    score: 0,
    pinned: 'selection',
  };
}

/** Pinned passages first, then search results; each id appears once. */
export function mergeChatPassages(
  pinned: readonly ChatPassage[],
  results: readonly ChatPassage[],
): ChatPassage[] {
  const seen = new Set<string>();
  const merged: ChatPassage[] = [];
  for (const passage of [...pinned, ...results]) {
    if (seen.has(passage.id)) continue;
    seen.add(passage.id);
    merged.push(passage);
  }
  return merged;
}

export interface AutoPickOptions {
  readonly maxPassages?: number;
  readonly maxBytes?: number;
  /** Search results per page, so one long page cannot crowd out the rest. */
  readonly maxPerPage?: number;
}

/**
 * Pre-selects what to share: pinned passages, then the best-ranked results,
 * within the passage count and the Free Plan byte budget. Passages that do
 * not fit are skipped rather than truncated.
 */
export function autoPickPassages(
  passages: readonly ChatPassage[],
  options: AutoPickOptions = {},
): string[] {
  const maxPassages = options.maxPassages ?? REMOTE_CONTEXT_LIMITS.maxPassages;
  const maxBytes =
    options.maxBytes ?? REMOTE_CONTEXT_LIMITS.freePlanPassageBytes;
  const maxPerPage = options.maxPerPage ?? 2;
  const picked: string[] = [];
  const perPage = new Map<string, number>();
  let bytes = 0;
  const ordered = [
    ...passages.filter((passage) => passage.pinned === 'selection'),
    ...passages.filter((passage) => passage.pinned === 'current-page'),
    ...passages.filter((passage) => !passage.pinned),
  ];
  for (const passage of ordered) {
    if (picked.length >= maxPassages) break;
    if (picked.includes(passage.id)) continue;
    const size = passageBytes(passage);
    if (size === 0 || bytes + size > maxBytes) continue;
    const onPage = perPage.get(passage.pageId) ?? 0;
    if (!passage.pinned && onPage >= maxPerPage) continue;
    picked.push(passage.id);
    perPage.set(passage.pageId, onPage + 1);
    bytes += size;
  }
  return picked;
}
