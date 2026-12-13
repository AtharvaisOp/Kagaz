import { describe, expect, it } from 'vitest';

import {
  OPEN_RESULT_CONFIRMATION,
  shouldConfirmStartOver,
} from './usePdfWorkspace';

describe('shouldConfirmStartOver', () => {
  it.each([
    [false, false, false],
    [true, false, true],
    [false, true, true],
    [true, true, true],
  ])(
    'returns the combined unsaved truth table',
    (workspace, extra, expected) => {
      expect(shouldConfirmStartOver(workspace, extra)).toBe(expected);
    },
  );
});

describe('OPEN_RESULT_CONFIRMATION', () => {
  it('warns that opening a result replaces the workspace and discards unsaved edits', () => {
    expect(OPEN_RESULT_CONFIRMATION).toContain(
      'replaces your current PDF workspace',
    );
    expect(OPEN_RESULT_CONFIRMATION).toMatch(
      /annotations.*form entries.*redactions.*watermarks/,
    );
  });
});
