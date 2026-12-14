import { type HexString } from '@/shared/core';

import { ARABIC_DUAL_JOINING_LETTERS, ARABIC_RIGHT_JOINING_LETTERS, VIRAMAS } from './joining-characters';

/**
 * Control characters and line/paragraph separators — replaced with a space so a
 * multi-line value still reads as one line.
 */
const LINE_BREAKING_CHARS = /[\p{Cc}\p{Zl}\p{Zp}]/gu;

/**
 * Every format and default-ignorable character. The rule is category-based, not
 * a list: bidi controls and marks, zero width spaces, joiners, tag characters,
 * fillers, variation selectors and so on, including characters these categories
 * gain later. Nearly all of them are invisible.
 */
const ALL_FORMAT_CHARS = /[\p{Cf}\p{Default_Ignorable_Code_Point}]/gu;

/**
 * The characters of `ALL_FORMAT_CHARS` that are removed from a display name.
 * The ones that stay choose how the character next to them is drawn:
 *
 * - U+200C / U+200D (zero width non-joiner / joiner) are left for
 *   `STRAY_JOINERS`, which looks at the characters around them.
 * - U+FE0F after a digit, `#` or `*` only when U+20E3 follows: a keycap.
 * - U+FE0E / U+FE0F after any other `\p{Emoji}` code point, where they choose
 *   text or emoji presentation. U+FE0F is removed after
 *   `\p{Emoji_Presentation}`, which is drawn as an emoji anyway.
 * - U+E0100–U+E01EF after a `\p{Unified_Ideograph}` code point, where they select
 *   the glyph variant of an ideograph in CJK names.
 *
 * "After" means directly after, checked before anything is removed, so a
 * selector separated from its base by a removed character, or following another
 * selector, is removed as well.
 *
 * Some names do lose something visible, which is accepted to keep the rule
 * short: the few format characters that are visible signs (Arabic number signs
 * U+0600–U+0605, U+06DD, U+08E2 and similar), tag characters of subdivision
 * flags, U+FE00–U+FE02 after an ideograph, and Mongolian variation selectors.
 *
 * The address book backend applies the same rule — keep both in sync.
 */
const REMOVED_FORMAT_CHARS = new RegExp(
  [
    '(?![\\u{200C}\\u{200D}])',
    '(?!(?<=[0-9#*])\\u{FE0F}\\u{20E3})',
    '(?!(?<=(?![0-9#*]|\\p{Emoji_Presentation})\\p{Emoji})\\u{FE0F})',
    '(?!(?<=(?![0-9#*])\\p{Emoji})\\u{FE0E})',
    '(?!(?<=\\p{Unified_Ideograph})[\\u{E0100}-\\u{E01EF}])',
    ALL_FORMAT_CHARS.source,
  ].join(''),
  'gu',
);

/**
 * Zero width joiners and non-joiners outside the places where they are known to
 * shape the text. Two such places are not covered: U+200C in joining scripts
 * other than Arabic, and U+200D after the last Arabic letter of a word. Must
 * run on NFD text without other invisible characters: there a virama is never
 * hidden inside a composed vowel sign, and the characters around a joiner are
 * the visible ones. A joiner is kept only:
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
const STRAY_JOINERS = new RegExp(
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
 *   controls, BOM, soft hyphen, tag characters, fillers, …) while keeping the
 *   selectors that choose the form of an emoji, a keycap or an ideograph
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
    .replace(REMOVED_FORMAT_CHARS, '')
    .normalize('NFD')
    .replace(STRAY_JOINERS, '')
    .trim()
    .replace(TRAILING_JOINER, '')
    .normalize('NFC');
};

/**
 * Removes every format and default-ignorable character. For matching only: a
 * displayed name keeps some of them, see `sanitizeDisplayName`.
 *
 * @param value Text to match
 *
 * @returns {String}
 */
export const removeFormatChars = (value: string): string => {
  return value.replace(ALL_FORMAT_CHARS, '');
};

/**
 * Key for checking whether two names are the same for the user. Names that
 * differ only in letter case, kind or number of spaces between words, or format
 * characters, including the ones a sanitized name keeps, get the same key. Use
 * it on both sides of every uniqueness check; never store or show it.
 *
 * @param name Name to compare, sanitized or not
 *
 * @returns {String} Comparison key
 */
export const getNameComparisonKey = (name: string): string => {
  return removeFormatChars(sanitizeDisplayName(name)).replace(/\s+/gu, ' ').trim().normalize('NFC').toLowerCase();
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
 * Check does arguments contain query string. Format characters are ignored on
 * both sides, the query is not trimmed.
 *
 * @param query String value
 * @param args Values to be checked
 *
 * @returns {Boolean}
 */
export const isStringsMatchQuery = (query: string, args: string[]): boolean => {
  return removeFormatChars(args.join('')).toLowerCase().includes(removeFormatChars(query).toLowerCase());
};

/**
 * Case-insensitive substring match for user-typed search. Format characters are
 * ignored on both sides, the query is not trimmed.
 *
 * @param value Displayed text
 * @param searchString Query
 *
 * @returns {Boolean}
 */
export const includes = (value?: string, searchString = ''): boolean => {
  if (!value) return false;

  return removeFormatChars(value).toLowerCase().includes(removeFormatChars(searchString).toLowerCase());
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
