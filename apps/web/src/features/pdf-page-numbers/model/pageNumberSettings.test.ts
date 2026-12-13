import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PAGE_NUMBER_SETTINGS,
  firstUnsupportedCharacter,
  stampTexts,
  validatePageNumberSettings,
  type PageNumberSettings,
} from './pageNumberSettings';

const settings = (patch: Partial<PageNumberSettings>): PageNumberSettings => ({
  ...DEFAULT_PAGE_NUMBER_SETTINGS,
  ...patch,
});

describe('page number settings', () => {
  it('fills each format with the running number and last number', () => {
    const base = settings({
      numbering: {
        kind: 'page',
        templateId: 'page-n-of-total',
        startNumber: 3,
      },
      headerText: 'Draft {n}/{total}',
    });
    expect(stampTexts(base, 0, 4)).toEqual({
      number: 'Page 3 of 6',
      header: 'Draft 3/6',
      footer: '',
    });
    expect(
      stampTexts(
        settings({
          numbering: {
            kind: 'page',
            templateId: 'n-slash-total',
            startNumber: 1,
          },
        }),
        1,
        2,
      ).number,
    ).toBe('2 / 2');
  });

  it('zero-pads Bates labels from the chosen start', () => {
    const bates = settings({
      numbering: { kind: 'bates', prefix: 'ACME-', digits: 6, start: 41 },
    });
    expect(stampTexts(bates, 0, 3).number).toBe('ACME-000041');
    expect(stampTexts(bates, 2, 3).number).toBe('ACME-000043');
  });

  it('accepts defaults and Western European text', () => {
    expect(validatePageNumberSettings(DEFAULT_PAGE_NUMBER_SETTINGS)).toBeNull();
    expect(
      validatePageNumberSettings(
        settings({ headerText: 'Café – €5 “Résumé”' }),
      ),
    ).toBeNull();
  });

  it('rejects text Helvetica cannot draw with a clear message', () => {
    expect(firstUnsupportedCharacter('Page ✓')).toBe('✓');
    expect(
      validatePageNumberSettings(settings({ footerText: 'पृष्ठ' })),
    ).toMatch(/Footer contains .* Helvetica font cannot draw/);
  });

  it('rejects out-of-range sizes, Bates overflow and slot collisions', () => {
    expect(validatePageNumberSettings(settings({ fontSize: 2 }))).toMatch(
      /Font size/,
    );
    expect(
      validatePageNumberSettings(
        settings({
          numbering: { kind: 'bates', prefix: '', digits: 2, start: 100 },
        }),
      ),
    ).toMatch(/fits in 2 digits/);
    expect(
      validatePageNumberSettings(
        settings({
          position: { vertical: 'top', horizontal: 'center' },
          headerText: 'Title',
        }),
      ),
    ).toMatch(/top centre/);
  });
});
