import { describe, expect, it } from 'vitest';
import type {
  AssistantGroundedAnswer,
  ExplicitContextShareRequest,
} from '@kagaz/shared-types';
import type { WorkspacePage } from '../../pdf-workspace/model/types';
import {
  buildAnswerSuggestions,
  describeSuggestion,
  toAsciiNote,
} from './answerSuggestions';
import { readSuggestedActions } from './assistantClient';

const pages: WorkspacePage[] = ['p1', 'p2', 'p3'].map((id, index) => ({
  id,
  sourceDocumentId: 's',
  sourcePageIndex: index,
  rotationDelta: 0,
}));

const context: ExplicitContextShareRequest = {
  question: 'What is the PRN?',
  selectedPassageIds: ['a', 'b'],
  passages: [
    {
      passageId: 'a',
      text: 'PRN : 124BTCM1063',
      citation: { workspacePageId: 'p3', pageNumber: 3 },
    },
    {
      passageId: 'b',
      text: 'NAME : Atharva',
      citation: { workspacePageId: 'p1', pageNumber: 1 },
    },
  ],
  contextCharacters: 31,
  documentTextTrust: 'untrusted_document_data',
  privacyDisclosure: 'x',
};

function answer(
  overrides: Partial<AssistantGroundedAnswer> = {},
): AssistantGroundedAnswer {
  return {
    status: 'answered',
    text: 'The PRN is “124BTCM1063” — see the header…',
    citations: ['a', 'b'],
    suggestedActions: [],
    ...overrides,
  };
}

describe('ASCII notes', () => {
  it('maps common typography and drops other characters', () => {
    expect(toAsciiNote('“Due” – in 30 days… • ok क')).toBe(
      '"Due" - in 30 days... * ok',
    );
    expect(toAsciiNote('क ख')).toBeNull();
  });

  it('shortens long text at a word boundary', () => {
    const note = toAsciiNote('word '.repeat(80))!;
    expect(note.length).toBeLessThanOrEqual(200);
    expect(note.endsWith('word...')).toBe(true);
  });
});

describe('answer suggestions', () => {
  it('offers a note on the first cited page and a download of all cited pages', () => {
    const suggestions = buildAnswerSuggestions(answer(), context, pages);
    expect(suggestions).toEqual([
      {
        id: 'local-note:p3',
        origin: 'local',
        kind: 'add_note',
        pageId: 'p3',
        pageNumber: 3,
        note: 'The PRN is "124BTCM1063" - see the header...',
      },
      {
        id: 'extract:p1,p3',
        origin: 'local',
        kind: 'extract_pages',
        pageIds: ['p1', 'p3'],
        pageNumbers: [1, 3],
      },
    ]);
    expect(describeSuggestion(suggestions[1]!).title).toBe(
      'Download pages 1, 3 as a PDF',
    );
  });

  it('prefers the AI note for a page and marks AI-proposed downloads', () => {
    const suggestions = buildAnswerSuggestions(
      answer({
        suggestedActions: [
          { kind: 'add_note', passageId: 'a', note: 'PRN 124BTCM1063' },
          { kind: 'extract_pages', passageId: 'a', note: '' },
        ],
      }),
      context,
      pages,
    );
    expect(suggestions.map((item) => [item.id, item.origin])).toEqual([
      ['ai-note:p3', 'ai'],
      ['extract:p1,p3', 'ai'],
    ]);
  });

  it('offers nothing without an answer or when cited pages were removed', () => {
    expect(
      buildAnswerSuggestions(
        answer({ status: 'insufficient-evidence', citations: [] }),
        context,
        pages,
      ),
    ).toEqual([]);
    expect(buildAnswerSuggestions(answer(), context, [])).toEqual([]);
  });
});

describe('suggested actions in the API response', () => {
  it('keeps only cited, well-formed suggestions on answered responses', () => {
    expect(
      readSuggestedActions(
        [
          { kind: 'add_note', passageId: 'a', note: 'ok' },
          { kind: 'add_note', passageId: 'z', note: 'uncited' },
          { kind: 'delete_page', passageId: 'a', note: '' },
          { kind: 'go_to_page', passageId: 'a', note: 'not empty' },
          { kind: 'add_note', passageId: 'a', note: 'unicode – dash' },
          { kind: 'extract_pages', passageId: 'b', note: '' },
        ],
        'answered',
        ['a', 'b'],
      ),
    ).toEqual([{ kind: 'add_note', passageId: 'a', note: 'ok' }]);
    expect(
      readSuggestedActions(
        [{ kind: 'extract_pages', passageId: 'a', note: '' }],
        'refused',
        ['a'],
      ),
    ).toEqual([]);
    expect(readSuggestedActions(undefined, 'answered', ['a'])).toEqual([]);
  });
});
