import { describe, expect, it } from 'vitest';
import { resolvePageScope } from './pageScope';

describe('page scope', () => {
  it('expands All pages and sorts ranges into document order', () => {
    expect(resolvePageScope({ kind: 'all' }, 3)).toEqual({
      ok: true,
      indexes: [0, 1, 2],
    });
    expect(
      resolvePageScope({ kind: 'range', expression: '5, 1-2' }, 5),
    ).toEqual({ ok: true, indexes: [0, 1, 4] });
  });

  it('explains invalid ranges', () => {
    const result = resolvePageScope({ kind: 'range', expression: '9' }, 3);
    expect(result).toEqual({
      ok: false,
      message: 'One or more pages are outside this document.',
    });
  });
});
