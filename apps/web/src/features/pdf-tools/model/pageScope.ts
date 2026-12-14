import { HeavyPdfError } from '../../pdf-heavy-tools/uploadHeavyPdf';
import {
  parsePageRange,
  type PageRangeError,
} from '../../pdf-workspace/model/rangeParser';

/** Which pages a tool applies to. Ranges use one-based numbers, e.g. "1-3, 5". */
export type PageScope =
  | { readonly kind: 'all' }
  | { readonly kind: 'range'; readonly expression: string };

const RANGE_MESSAGES: Record<PageRangeError, string> = {
  empty: 'Enter at least one page number, or choose All pages.',
  'invalid-token': 'Use page numbers and ranges such as 1-3, 5.',
  'invalid-page': 'Page numbers must be positive whole numbers.',
  'out-of-bounds': 'One or more pages are outside this document.',
  'descending-range':
    'Ranges must go from the smaller page to the larger page.',
  'invalid-page-count': 'This document has no pages.',
};

export type PageScopeResult =
  | { readonly ok: true; readonly indexes: readonly number[] }
  | { readonly ok: false; readonly message: string };

/** Resolve a scope to sorted, unique zero-based page indexes. */
export function resolvePageScope(
  scope: PageScope,
  pageCount: number,
): PageScopeResult {
  if (!Number.isInteger(pageCount) || pageCount <= 0)
    return { ok: false, message: RANGE_MESSAGES['invalid-page-count'] };
  if (scope.kind === 'all')
    return {
      ok: true,
      indexes: Array.from({ length: pageCount }, (_, index) => index),
    };
  const parsed = parsePageRange(scope.expression, pageCount);
  if (!parsed.ok) return { ok: false, message: RANGE_MESSAGES[parsed.error] };
  // Applying in document order keeps counters predictable ("5, 1" numbers 1 then 5).
  return { ok: true, indexes: [...parsed.indexes].sort((a, b) => a - b) };
}

/**
 * Error whose message is written for people. It extends HeavyPdfError because
 * the shared derivative lifecycle shows that family's messages verbatim.
 */
export class PageToolError extends HeavyPdfError {
  constructor(message: string) {
    super(message);
    this.name = 'PageToolError';
  }
}
