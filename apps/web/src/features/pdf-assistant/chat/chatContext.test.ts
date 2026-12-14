import { describe, expect, it } from 'vitest';
import type { WorkspacePage } from '../../pdf-workspace/model/types';
import { sourcePageKey } from '../retrieval/index';
import {
  autoPickPassages,
  mergeChatPassages,
  selectionPassage,
  type ChatPassage,
} from './chatContext';

const pages: WorkspacePage[] = [
  { id: 'p1', sourceDocumentId: 's', sourcePageIndex: 0, rotationDelta: 0 },
  { id: 'p2', sourceDocumentId: 's', sourcePageIndex: 1, rotationDelta: 0 },
];

function passage(
  id: string,
  pageId: string,
  text: string,
  pinned?: ChatPassage['pinned'],
): ChatPassage {
  return {
    id,
    pageId,
    pageNumber: pageId === 'p1' ? 1 : 2,
    sourcePageKey: `key-${pageId}`,
    provenance: 'source-pdf',
    chunkIndex: 0,
    excerpt: text.slice(0, 420),
    passageText: text,
    matchReason: 'matched',
    matchedTerms: [],
    score: 1,
    ...(pinned ? { pinned } : {}),
  };
}

describe('AI Chat passage auto-pick', () => {
  it('puts the PDF selection first, then the viewed page, then ranked results', () => {
    const picked = autoPickPassages([
      passage('r1', 'p1', 'ranked one'),
      passage('page', 'p2', 'viewed page', 'current-page'),
      passage('sel', 'p2', 'selected text', 'selection'),
    ]);
    expect(picked).toEqual(['sel', 'page', 'r1']);
  });

  it('respects the passage count, per-page cap and byte budget', () => {
    const many = Array.from({ length: 8 }, (_, index) =>
      passage(`r${index}`, index < 4 ? 'p1' : 'p2', `text ${index}`),
    );
    expect(autoPickPassages(many)).toEqual(['r0', 'r1', 'r4', 'r5']);
    expect(autoPickPassages(many, { maxPerPage: 5 })).toEqual([
      'r0',
      'r1',
      'r2',
      'r3',
      'r4',
    ]);
    const large = [
      passage('big', 'p1', 'x'.repeat(4_000)),
      passage('too-big', 'p2', 'y'.repeat(1_000)),
      passage('small', 'p2', 'fits'),
    ];
    expect(autoPickPassages(large)).toEqual(['big', 'small']);
  });

  it('counts UTF-8 bytes, not characters', () => {
    const devanagari = 'क'.repeat(1_000); // 3,000 bytes
    expect(
      autoPickPassages([
        passage('a', 'p1', devanagari),
        passage('b', 'p2', devanagari),
      ]),
    ).toEqual(['a']);
  });

  it('merges pinned passages ahead of results without duplicates', () => {
    const pinned = passage('same', 'p1', 'a', 'current-page');
    expect(
      mergeChatPassages(
        [pinned],
        [passage('same', 'p1', 'a'), passage('other', 'p2', 'b')],
      ).map((item) => item.id),
    ).toEqual(['same', 'other']);
  });
});

describe('PDF selection passage', () => {
  it('normalizes whitespace and keeps the page and source key', () => {
    const result = selectionPassage(
      { pageId: 'p2', text: '  PRN :\n 124BTCM1063  ' },
      pages,
    );
    expect(result).toMatchObject({
      id: 'p2:selection',
      pageId: 'p2',
      pageNumber: 2,
      sourcePageKey: sourcePageKey(pages[1]!),
      passageText: 'PRN : 124BTCM1063',
      pinned: 'selection',
    });
  });

  it('ignores empty selections and pages no longer in the workspace', () => {
    expect(selectionPassage({ pageId: 'p1', text: '   ' }, pages)).toBeNull();
    expect(selectionPassage({ pageId: 'gone', text: 'x' }, pages)).toBeNull();
    expect(selectionPassage(null, pages)).toBeNull();
  });
});
