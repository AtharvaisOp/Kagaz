import type {
  AssistantGroundedAnswer,
  ExplicitContextShareRequest,
} from '@kagaz/shared-types';
import type { WorkspacePage } from '../../pdf-workspace/model/types';

export const MAX_NOTE_CHARACTERS = 200;

/** A follow-up the user can preview and apply after an answer. */
export type AnswerSuggestion =
  | {
      readonly id: string;
      readonly origin: 'local' | 'ai';
      readonly kind: 'add_note';
      readonly pageId: string;
      readonly pageNumber: number;
      readonly note: string;
    }
  | {
      readonly id: string;
      readonly origin: 'local' | 'ai';
      readonly kind: 'extract_pages';
      readonly pageIds: readonly string[];
      readonly pageNumbers: readonly number[];
    };

/** A character class from code points, kept as numbers for readable source. */
function charClass(...codes: readonly (number | readonly [number, number])[]) {
  const parts = codes.map((code) =>
    typeof code === 'number'
      ? String.fromCodePoint(code)
      : `${String.fromCodePoint(code[0])}-${String.fromCodePoint(code[1])}`,
  );
  return new RegExp(`[${parts.join('')}]`, 'gu');
}

const ASCII_REPLACEMENTS: readonly (readonly [RegExp, string])[] = [
  // Curly and prime single quotes.
  [charClass(0x2018, 0x2019, 0x201a, 0x2032), "'"],
  // Curly and prime double quotes.
  [charClass(0x201c, 0x201d, 0x201e, 0x2033), '"'],
  // Hyphens, dashes and the minus sign.
  [charClass([0x2010, 0x2015], 0x2212), '-'],
  // Ellipsis.
  [charClass(0x2026), '...'],
  // No-break and typographic spaces.
  [charClass(0x00a0, [0x2000, 0x200b], 0x202f, 0x205f, 0x3000), ' '],
  // Bullet.
  [charClass(0x2022), '*'],
];

/**
 * Notes are limited to printable ASCII by the editor's validation, so common
 * typography is mapped and anything else is dropped. Returns null when
 * nothing readable remains.
 */
export function toAsciiNote(
  text: string,
  maximum = MAX_NOTE_CHARACTERS,
): string | null {
  let value = text;
  for (const [pattern, replacement] of ASCII_REPLACEMENTS)
    value = value.replace(pattern, replacement);
  value = value
    .replace(/[^\x20-\x7e]+/gu, ' ')
    .replace(/\s+/gu, ' ')
    .trim();
  if (!value) return null;
  if (value.length <= maximum) return value;
  const cut = value.slice(0, maximum - 3);
  const boundary = cut.lastIndexOf(' ');
  return `${(boundary > maximum / 2 ? cut.slice(0, boundary) : cut).trimEnd()}...`;
}

/**
 * Builds suggestions from the answer's citations (always available) and the
 * model's own suggestions (already validated on the server and client).
 * Every suggestion resolves to a page in the current workspace or is dropped.
 */
export function buildAnswerSuggestions(
  answer: AssistantGroundedAnswer,
  context: ExplicitContextShareRequest,
  pages: readonly WorkspacePage[],
): AnswerSuggestion[] {
  if (answer.status !== 'answered') return [];
  const pageOf = (passageId: string) => {
    const passage = context.passages.find(
      (candidate) => candidate.passageId === passageId,
    );
    const index = passage
      ? pages.findIndex((page) => page.id === passage.citation.workspacePageId)
      : -1;
    const page = pages[index];
    return page ? { pageId: page.id, pageNumber: index + 1 } : null;
  };

  const citedPages: { pageId: string; pageNumber: number }[] = [];
  for (const citation of answer.citations) {
    const page = pageOf(citation);
    if (page && !citedPages.some((cited) => cited.pageId === page.pageId))
      citedPages.push(page);
  }
  if (citedPages.length === 0) return [];

  const suggestions: AnswerSuggestion[] = [];
  const notePages = new Set<string>();
  for (const action of answer.suggestedActions) {
    if (action.kind !== 'add_note') continue;
    const page = pageOf(action.passageId);
    const note = toAsciiNote(action.note);
    if (!page || !note || notePages.has(page.pageId)) continue;
    notePages.add(page.pageId);
    suggestions.push({
      id: `ai-note:${page.pageId}`,
      origin: 'ai',
      kind: 'add_note',
      ...page,
      note,
    });
  }
  const firstCited = citedPages[0]!;
  const answerNote = toAsciiNote(answer.text);
  if (answerNote && !notePages.has(firstCited.pageId))
    suggestions.push({
      id: `local-note:${firstCited.pageId}`,
      origin: 'local',
      kind: 'add_note',
      ...firstCited,
      note: answerNote,
    });

  const sorted = [...citedPages].sort((a, b) => a.pageNumber - b.pageNumber);
  suggestions.push({
    id: `extract:${sorted.map((page) => page.pageId).join(',')}`,
    origin: answer.suggestedActions.some(
      (action) => action.kind === 'extract_pages',
    )
      ? 'ai'
      : 'local',
    kind: 'extract_pages',
    pageIds: sorted.map((page) => page.pageId),
    pageNumbers: sorted.map((page) => page.pageNumber),
  });
  return suggestions;
}

export function describeSuggestion(suggestion: AnswerSuggestion): {
  readonly title: string;
  readonly detail: string;
} {
  if (suggestion.kind === 'add_note')
    return {
      title: `Add a note on page ${suggestion.pageNumber}`,
      detail:
        'Places this text as an editable note in the middle of the page. Undo removes it.',
    };
  const label =
    suggestion.pageNumbers.length === 1
      ? `page ${suggestion.pageNumbers[0]}`
      : `pages ${suggestion.pageNumbers.join(', ')}`;
  return {
    title: `Download ${label} as a PDF`,
    detail:
      'Saves the cited pages, with your current edits, as a new file. The open document is not changed.',
  };
}
