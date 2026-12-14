import type { PageScope } from '../../pdf-tools/model/pageScope';

export type VerticalSlot = 'top' | 'bottom';
export type HorizontalSlot = 'left' | 'center' | 'right';

export interface StampPosition {
  readonly vertical: VerticalSlot;
  readonly horizontal: HorizontalSlot;
}

export const NUMBER_TEMPLATES = [
  { id: 'n', template: '{n}', label: '1' },
  { id: 'page-n', template: 'Page {n}', label: 'Page 1' },
  {
    id: 'page-n-of-total',
    template: 'Page {n} of {total}',
    label: 'Page 1 of 9',
  },
  { id: 'n-slash-total', template: '{n} / {total}', label: '1 / 9' },
] as const;

export type NumberTemplateId = (typeof NUMBER_TEMPLATES)[number]['id'];

export type NumberingMode =
  | {
      readonly kind: 'page';
      readonly templateId: NumberTemplateId;
      /** Number printed on the first stamped page. */
      readonly startNumber: number;
    }
  | {
      readonly kind: 'bates';
      readonly prefix: string;
      /** Zero-padded width of the counter, e.g. 6 → 000001. */
      readonly digits: number;
      readonly start: number;
    };

export interface PageNumberSettings {
  readonly numbering: NumberingMode;
  readonly position: StampPosition;
  readonly scope: PageScope;
  /** Printed top centre; may contain {n} and {total}. */
  readonly headerText: string;
  /** Printed bottom centre; may contain {n} and {total}. */
  readonly footerText: string;
  /** Points (1/72 in). */
  readonly fontSize: number;
  /** Distance from the visible page edge, in points. */
  readonly margin: number;
}

export const DEFAULT_PAGE_NUMBER_SETTINGS: PageNumberSettings = {
  numbering: { kind: 'page', templateId: 'page-n-of-total', startNumber: 1 },
  position: { vertical: 'bottom', horizontal: 'center' },
  scope: { kind: 'all' },
  headerText: '',
  footerText: '',
  fontSize: 10,
  margin: 28,
};

export const FONT_SIZE_LIMITS = { min: 6, max: 72 } as const;
export const MARGIN_LIMITS = { min: 0, max: 144 } as const;
export const BATES_DIGIT_LIMITS = { min: 1, max: 12 } as const;

/**
 * Characters StandardFonts.Helvetica can draw: WinAnsiEncoding is Latin-1
 * plus these 27 characters in the 0x80–0x9F range.
 */
const WIN_ANSI_EXTRAS = new Set('€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ');

export function isWinAnsiCharacter(character: string): boolean {
  const code = character.codePointAt(0);
  if (code === undefined) return false;
  return (
    (code >= 0x20 && code <= 0x7e) ||
    (code >= 0xa0 && code <= 0xff) ||
    WIN_ANSI_EXTRAS.has(character)
  );
}

/** First character Helvetica cannot draw, or null when all are supported. */
export function firstUnsupportedCharacter(text: string): string | null {
  for (const character of text) {
    if (!isWinAnsiCharacter(character)) return character;
  }
  return null;
}

function describeCharacter(character: string): string {
  const code = character.codePointAt(0) ?? 0;
  const hex = `U+${code.toString(16).toUpperCase().padStart(4, '0')}`;
  return code < 0x20 || code === 0x7f ? hex : `“${character}” (${hex})`;
}

export function fillTemplate(
  template: string,
  number: string,
  total: string,
): string {
  return template.replace(/\{n\}/g, number).replace(/\{total\}/g, total);
}

export interface PageStampTexts {
  readonly number: string;
  readonly header: string;
  readonly footer: string;
}

/**
 * Texts for the `ordinal`-th stamped page (0-based) out of `count`.
 * Counting starts at the chosen start value and only advances on stamped
 * pages; {total} is the number the last stamped page receives.
 */
export function stampTexts(
  settings: PageNumberSettings,
  ordinal: number,
  count: number,
): PageStampTexts {
  const { numbering } = settings;
  let number: string;
  let total: string;
  if (numbering.kind === 'bates') {
    const pad = (value: number) =>
      `${numbering.prefix}${String(value).padStart(numbering.digits, '0')}`;
    number = pad(numbering.start + ordinal);
    total = pad(numbering.start + count - 1);
  } else {
    const template =
      NUMBER_TEMPLATES.find((entry) => entry.id === numbering.templateId)
        ?.template ?? '{n}';
    const n = String(numbering.startNumber + ordinal);
    total = String(numbering.startNumber + count - 1);
    number = fillTemplate(template, n, total);
    return {
      number,
      header: fillTemplate(settings.headerText.trim(), n, total),
      footer: fillTemplate(settings.footerText.trim(), n, total),
    };
  }
  return {
    number,
    header: fillTemplate(settings.headerText.trim(), number, total),
    footer: fillTemplate(settings.footerText.trim(), number, total),
  };
}

function integerIn(value: number, min: number, max: number): boolean {
  return Number.isInteger(value) && value >= min && value <= max;
}

/** A message explaining why the settings cannot be applied, or null. */
export function validatePageNumberSettings(
  settings: PageNumberSettings,
): string | null {
  const { numbering, position } = settings;
  if (
    !Number.isFinite(settings.fontSize) ||
    settings.fontSize < FONT_SIZE_LIMITS.min ||
    settings.fontSize > FONT_SIZE_LIMITS.max
  )
    return `Font size must be between ${FONT_SIZE_LIMITS.min} and ${FONT_SIZE_LIMITS.max} pt.`;
  if (
    !Number.isFinite(settings.margin) ||
    settings.margin < MARGIN_LIMITS.min ||
    settings.margin > MARGIN_LIMITS.max
  )
    return `Margin must be between ${MARGIN_LIMITS.min} and ${MARGIN_LIMITS.max} pt.`;
  if (numbering.kind === 'page') {
    if (!integerIn(numbering.startNumber, 0, 999_999))
      return 'The starting number must be a whole number from 0 to 999999.';
  } else {
    if (
      !integerIn(
        numbering.digits,
        BATES_DIGIT_LIMITS.min,
        BATES_DIGIT_LIMITS.max,
      )
    )
      return `Bates digits must be between ${BATES_DIGIT_LIMITS.min} and ${BATES_DIGIT_LIMITS.max}.`;
    if (!integerIn(numbering.start, 0, 10 ** numbering.digits - 1))
      return `The Bates start must be a whole number that fits in ${numbering.digits} digits.`;
    if (numbering.prefix.length > 40)
      return 'Keep the Bates prefix to 40 characters or fewer.';
  }
  for (const [label, text] of [
    ['Bates prefix', numbering.kind === 'bates' ? numbering.prefix : ''],
    ['Header', settings.headerText],
    ['Footer', settings.footerText],
  ] as const) {
    if (text.length > 200) return `${label} text is limited to 200 characters.`;
    const unsupported = firstUnsupportedCharacter(text);
    if (unsupported)
      return `${label} contains ${describeCharacter(unsupported)}, which the built-in Helvetica font cannot draw. Use Latin (Western European) characters.`;
  }
  if (position.horizontal === 'center') {
    if (position.vertical === 'top' && settings.headerText.trim())
      return 'The header and the page number would both sit at the top centre. Move the number or clear the header.';
    if (position.vertical === 'bottom' && settings.footerText.trim())
      return 'The footer and the page number would both sit at the bottom centre. Move the number or clear the footer.';
  }
  return null;
}
