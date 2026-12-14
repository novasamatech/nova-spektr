import { type HexString } from '@/shared/core';

import { ARABIC_DUAL_JOINING_LETTERS, ARABIC_RIGHT_JOINING_LETTERS, VIRAMAS } from './joining-characters';

/**
 * Control characters and line/paragraph separators — replaced with a space so a
 * multi-line value still reads as one line.
 */
const LINE_BREAKING_CHARS = /[\p{Cc}\p{Zl}\p{Zp}]/gu;

/**
 * Format and default-ignorable characters removed from a display name. The rule
 * is category-based, not a list: every code point that is `\p{Cf}` or
 * `\p{Default_Ignorable_Code_Point}` is removed — bidi controls and marks, zero
 * width spaces, tag characters, fillers, variation selectors and so on — which
 * also covers characters these categories gain later. Three exceptions, each
 * because removing the character changes how the name reads:
 *
 * - U+200C / U+200D (zero width non-joiner / joiner) are left for
 *   `MEANINGLESS_JOINERS`, which looks at the characters around them.
 * - U+FE0E / U+FE0F are kept only right after a `\p{Emoji}` code point, where
 *   they choose text or emoji presentation and build keycaps.
 * - U+E0100–U+E01EF are kept only right after a `\p{Unified_Ideograph}` code
 *   point, where they select the glyph variant of an ideograph in CJK names.
 *
 * "Right after" is checked before anything is removed, so a selector separated
 * from its base by a removed character, or following another selector, is
 * removed as well. The address book backend applies the same rule — keep both
 * in sync.
 */
const FORMAT_CHARS =
  /(?![\u{200C}\u{200D}]|(?<=\p{Emoji})[\u{FE0E}\u{FE0F}]|(?<=\p{Unified_Ideograph})[\u{E0100}-\u{E01EF}])[\p{Cf}\p{Default_Ignorable_Code_Point}]/gu;

/**
 * Zero width joiners and non-joiners that do not change how the name is drawn.
 * Must run on NFD text without other invisible characters: there a virama is
 * never hidden inside a composed vowel sign, and the characters around a joiner
 * are the visible ones. A joiner is kept only:
 *
 * - After a virama, where it chooses the form of an Indic conjunct. Other
 *   combining marks may stand in between, as canonical ordering can put them
 *   there;
 * - U+200C between two Arabic letters that would otherwise connect, with any
 *   combining marks in between, as in Persian compound words;
 * - U+200D between two pictographic characters, the first one optionally with a
 *   skin tone and an emoji presentation selector, where it builds one emoji;
 * - U+200D directly between the letter ra and the virama of the same script, in
 *   Bengali and Kannada, where it selects ra with a subscript consonant instead
 *   of reph.
 */
const MEANINGLESS_JOINERS = new RegExp(
  [
    `(?<![${VIRAMAS}]\\p{M}*)`,
    `(?!(?<=[${ARABIC_DUAL_JOINING_LETTERS}]\\p{M}*)\\u{200C}\\p{M}*[${ARABIC_DUAL_JOINING_LETTERS}${ARABIC_RIGHT_JOINING_LETTERS}])`,
    '(?!(?<=\\p{Extended_Pictographic}\\p{Emoji_Modifier}?\\u{FE0F}?)\\u{200D}\\p{Extended_Pictographic})',
    '(?!(?<=\\u{9B0})\\u{200D}\\u{9CD})',
    '(?!(?<=\\u{CB0})\\u{200D}\\u{CCD})',
    '[\\u{200C}\\u{200D}]',
  ].join(''),
  'gu',
);

/**
 * A joiner kept after a virama shapes nothing when no letter follows it. Only
 * one can be left at the end: of several joiners in a row the first one is kept
 * at most.
 */
const TRAILING_JOINER = /[\u{200C}\u{200D}]$/u;

/**
 * Sanitizes a name shown to the user as a single line of text — contact, wallet
 * or identity name — by:
 *
 * - Replacing control characters and line/paragraph separators with a space
 * - Removing format and default-ignorable characters (zero width space, bidi
 *   controls, BOM, soft hyphen, tag characters, fillers, …) while keeping emoji
 *   presentation selectors after an emoji and ideographic variation selectors
 *   after an ideograph
 * - Removing the joiners U+200C / U+200D unless they shape Indic or Arabic-script
 *   text or build an emoji sequence
 * - Trimming leading/trailing whitespace and joiners, so a name made of joiners
 *   only sanitizes to an empty string
 * - Normalizing Unicode to NFC form
 *
 * Sanitizing a sanitized name never changes it.
 *
 * @param name Name to sanitize
 *
 * @returns {String} Sanitized name
 */
export const sanitizeDisplayName = (name: string): string => {
  return name
    .replace(LINE_BREAKING_CHARS, ' ')
    .replace(FORMAT_CHARS, '')
    .normalize('NFD')
    .replace(MEANINGLESS_JOINERS, '')
    .trim()
    .replace(TRAILING_JOINER, '')
    .normalize('NFC');
};

/**
 * Validates that a contact name is not empty after sanitization
 *
 * @param name Contact name to validate
 *
 * @returns {Boolean}
 */
export const isValidContactName = (name: string): boolean => {
  return sanitizeDisplayName(name).length > 0;
};

/**
 * Validate Polkadot Vault QR format
 *
 * @param value Qr code to validate
 *
 * @returns {Boolean}
 */
export const validateSignerFormat = (value: string): boolean => {
  return validateSubstrateSignerFormat(value) || validateEthereumSignerFormat(value);
};

/**
 * Validate Substrate QR format
 *
 * @param value Qr code to validate
 *
 * @returns {Boolean}
 */
export const validateSubstrateSignerFormat = (value: string): boolean => {
  return /^substrate:[a-zA-Z0-9]+:0x[a-zA-Z0-9]+$/.test(value);
};

/**
 * Validate Ethereum QR format
 *
 * @param value Qr code to validate
 *
 * @returns {Boolean}
 */
export const validateEthereumSignerFormat = (value: string): boolean => {
  return /^ethereum:0x[a-zA-Z0-9]+:0x[a-zA-Z0-9]+$/.test(value);
};

/**
 * Copies string value to clipboard
 *
 * @param text Value to copy
 *
 * @returns {Promise}
 */
export const copyToClipboard = async (text = ''): Promise<void> => {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    console.warn('Clipboard is not supported');
  }
};

/**
 * Check does arguments contain query string
 *
 * @param query String value
 * @param args Values to be checked
 *
 * @returns {Boolean}
 */
export const isStringsMatchQuery = (query: string, args: string[]): boolean => {
  return args.reduce((acc, word) => acc.concat(word.toLowerCase()), '').includes(query.toLowerCase());
};

export const includes = (value?: string, searchString = ''): boolean => {
  if (!value) return false;

  return value.toLowerCase().includes(searchString.toLowerCase());
};

export const includesMultiple = (values: (string | undefined)[], searchString = ''): boolean => {
  return values.some((value) => includes(value, searchString));
};

/**
 * Truncate text leaving fixed number of characters
 *
 * @param text Text to truncate
 * @param start Number of leading symbols
 * @param end Number of ending symbols
 *
 * @returns {String}
 */
export const truncate = (text: string, start = 5, end = start): string => {
  if (text.length <= start + end) return text;

  return `${text.slice(0, start)}...${text.slice(-1 * end)}`;
};

/**
 * Formats the section and method of transaction to the format: Section split
 * camel case to separate words, 1st capital: Method split camel case to
 * separate words - 1st capital
 *
 * @param section Extrinsic call section
 * @param method Extrinsic call method
 *
 * @returns {String}
 */
export const formatSectionAndMethod = (section: string, method: string): string => {
  const splitFn = (value: string) => `${value[0]?.toUpperCase()}${value.slice(1)}`;

  const sectionSplit = section.replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase();
  const methodSplit = method.replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase();

  return `${splitFn(sectionSplit)}: ${splitFn(methodSplit)}`;
};

/**
 * Formats number without exponential notation and removes trailing zeros
 *
 * @param value Number to format
 * @param maxPrecision Maximum number of characters in decimal part
 *
 * @returns {String}
 */
export const toFixedNotation = (value: number, maxPrecision = 20): string => {
  const fixedValue = value.toFixed(maxPrecision);
  const decimalPart = fixedValue.split('.')[1];
  if (!decimalPart) return value.toString();

  const trailingZeros = decimalPart.search(/0+(?![1-9])+$/g);
  if (trailingZeros === -1) {
    return fixedValue;
  }

  return value.toFixed(trailingZeros);
};

/**
 * Splits string in camelCase by capital letters and adds spaces
 *
 * @param value String in camel case
 *
 * @returns {String}
 */
export const splitCamelCaseString = (value: string): string => {
  return value.replace(/([a-zA-Z])(?=[A-Z])/g, '$1 ');
};

/**
 * Add leading zero to the number below 10
 *
 * @param value Number to edit
 *
 * @returns {String}
 */
export const addLeadingZero = (value: number): string => {
  return value < 10 ? `0${value}` : `${value}`;
};

export const isHex = (v: string): v is HexString => {
  return v.startsWith('0x');
};

const romanNumbersLookup = [
  ['M', 1000],
  ['CM', 900],
  ['D', 500],
  ['CD', 400],
  ['C', 100],
  ['XC', 90],
  ['L', 50],
  ['XL', 40],
  ['X', 10],
  ['IX', 9],
  ['V', 5],
  ['IV', 4],
  ['I', 1],
] as const;

export const toRomanNumeral = (num: number) => {
  if (num === 0) {
    return '0';
  }

  return romanNumbersLookup.reduce((acc, [k, v]) => {
    acc += k.repeat(Math.floor(num / v));
    num = num % v;

    return acc;
  }, '');
};

export const fromRomanNumeral = (roman: string): number => {
  let accumulator = 0;
  for (let i = 0; i < roman.length; i++) {
    if (roman[i] === 'I' && roman[i + 1] === 'V') {
      accumulator += 4;
      i++;
    } else if (roman[i] === 'I' && roman[i + 1] === 'X') {
      accumulator += 9;
      i++;
    } else if (roman[i] === 'X' && roman[i + 1] === 'L') {
      accumulator += 40;
      i++;
    } else if (roman[i] === 'X' && roman[i + 1] === 'C') {
      accumulator += 90;
      i++;
    } else if (roman[i] === 'C' && roman[i + 1] === 'D') {
      accumulator += 400;
      i++;
    } else if (roman[i] === 'C' && roman[i + 1] === 'M') {
      accumulator += 900;
      i++;
    } else {
      const lookup = romanNumbersLookup.find((x) => x[0] === roman[i]);
      if (lookup) {
        accumulator += lookup[1];
      }
    }
  }
  return accumulator;
};
