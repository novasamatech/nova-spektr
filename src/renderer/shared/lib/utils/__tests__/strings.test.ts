import {
  formatSectionAndMethod,
  getNameComparisonKey,
  includes,
  includesMultiple,
  isStringsMatchQuery,
  isValidContactName,
  sanitizeDisplayName,
  splitCamelCaseString,
} from '../strings';

describe('sanitizeDisplayName', () => {
  it('returns regular name unchanged', () => {
    expect(sanitizeDisplayName('Alice')).toBe('Alice');
  });

  it('trims leading and trailing whitespace', () => {
    expect(sanitizeDisplayName('  Alice  ')).toBe('Alice');
  });

  it('returns empty string for empty input', () => {
    expect(sanitizeDisplayName('')).toBe('');
  });

  it('removes zero-width space \\u200B', () => {
    expect(sanitizeDisplayName('Alice\u200BBob')).toBe('AliceBob');
  });

  it('removes word joiner \\u2060', () => {
    expect(sanitizeDisplayName('Alice\u2060Bob')).toBe('AliceBob');
  });

  it('removes BOM \\uFEFF prepended to name', () => {
    expect(sanitizeDisplayName('\uFEFFAlice')).toBe('Alice');
  });

  it('removes soft hyphen \\u00AD', () => {
    expect(sanitizeDisplayName('Alice\u00ADBob')).toBe('AliceBob');
  });

  it('removes Mongolian vowel separator \\u180E', () => {
    expect(sanitizeDisplayName('Alice\u180EBob')).toBe('AliceBob');
  });

  it('removes directional formatting character \\u202A (left-to-right embedding)', () => {
    expect(sanitizeDisplayName('\u202AAlice\u202C')).toBe('Alice');
  });

  it('removes right-to-left override \\u202E', () => {
    expect(sanitizeDisplayName('\u202EAlice')).toBe('Alice');
  });

  it('removes directional isolate characters \\u2066-\\u2069', () => {
    expect(sanitizeDisplayName('\u2066Alice\u2069')).toBe('Alice');
  });

  it('returns empty string for name composed entirely of invisible characters', () => {
    expect(sanitizeDisplayName('\u200B\u200C\uFEFF\u2060')).toBe('');
  });

  it('normalizes NFD to NFC (e + combining accent → é)', () => {
    const nfd = 'e\u0301'; // e + combining acute accent = 2 codepoints
    const nfc = '\u00E9'; // é as single codepoint
    expect(sanitizeDisplayName(nfd)).toBe(nfc);
    expect(sanitizeDisplayName(nfd).length).toBe(1);
  });

  it('combines trim, invisible char removal, and NFC normalization', () => {
    const name = '  \uFEFFe\u0301\u200Btest  ';
    expect(sanitizeDisplayName(name)).toBe('\u00E9test');
  });

  it('replaces line breaks, tabs and other control characters with a space', () => {
    expect(sanitizeDisplayName('Alice\nBob')).toBe('Alice Bob');
    expect(sanitizeDisplayName('Alice\r\tBob')).toBe('Alice  Bob');
    expect(sanitizeDisplayName('Alice\u0000Bob')).toBe('Alice Bob');
    expect(sanitizeDisplayName('Alice\u0085Bob')).toBe('Alice Bob');
  });

  it('replaces line and paragraph separators with a space', () => {
    expect(sanitizeDisplayName('Alice\u2028Bob\u2029')).toBe('Alice Bob');
  });

  it('keeps regular names in other scripts and emoji unchanged', () => {
    expect(sanitizeDisplayName('Алиса 🚀')).toBe('Алиса 🚀');
    expect(sanitizeDisplayName('日本語 name')).toBe('日本語 name');
  });
});

const formatCodePoint = (codePoint: number) => `U+${codePoint.toString(16).toUpperCase().padStart(4, '0')}`;
const createRange = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, index) => from + index);

const REMOVED_CODE_POINTS = [
  // Arabic letter mark
  0x061c,
  // Tag block: language tag, then the first, a middle and the last tag character
  0xe0001,
  0xe0020,
  0xe0041,
  0xe007f,
  // Soft hyphen, Mongolian vowel separator, zero width space, direction marks
  0x00ad,
  0x180e,
  0x200b,
  0x200e,
  0x200f,
  // Bidi embeddings and overrides
  ...createRange(0x202a, 0x202e),
  // Word joiner and invisible operators
  ...createRange(0x2060, 0x2064),
  // Reserved default-ignorable code point between the two ranges
  0x2065,
  // Bidi isolates and deprecated format controls
  ...createRange(0x2066, 0x206f),
  // Byte order mark
  0xfeff,
  // Fillers
  0x115f,
  0x1160,
  0x3164,
  0xffa0,
  // Combining grapheme joiner and Khmer inherent vowels
  0x034f,
  0x17b4,
  0x17b5,
  // Variation selectors that are never kept
  0x180b,
  0xfe00,
  0xfe0d,
  // Code points on both sides of the ideographic variation selectors
  0xe00ff,
  0xe01f0,
  // Interlinear annotation anchor
  0xfff9,
];

const REMOVED_CASES: [label: string, char: string][] = REMOVED_CODE_POINTS.map((codePoint) => [
  formatCodePoint(codePoint),
  String.fromCodePoint(codePoint),
]);

const KEPT_CASES: [title: string, name: string][] = [
  ['emoji with an emoji presentation selector', '\u2764\uFE0F'],
  ['emoji with a text presentation selector', '\u2764\uFE0E'],
  ['digit keycap sequence', '1\uFE0F\u20E3'],
  ['number sign keycap sequence', '#\uFE0F\u20E3'],
  ['text presentation selector after an emoji shown in colour', '\u{1F680}\u{FE0E}'],
  ['ideograph with an ideographic variation selector', '\u845B\u{E0100}'],
  ['supplementary ideograph with the last ideographic variation selector', '\u{20000}\u{E01EF}'],
  ['regional indicator flag', '\u{1F1E9}\u{1F1EA}'],
  ['name mixing Latin text, an emoji and an ideograph variant', 'Alice \u2764\uFE0F \u845B\u{E0100}'],
];

const CHANGED_CASES: [title: string, name: string, expected: string][] = [
  ['emoji presentation selector after a Latin letter', 'a\uFE0Fb', 'ab'],
  ['text presentation selector after a Latin letter', 'a\uFE0Eb', 'ab'],
  ['text presentation selector after a digit', 'Tier 1\u{FE0E}', 'Tier 1'],
  ['emoji presentation selector after a digit', 'Tier 1\u{FE0F}', 'Tier 1'],
  ['text presentation selector in a keycap sequence', '1\u{FE0E}\u{20E3}', '1\u{20E3}'],
  ['emoji presentation selector between a number sign and a digit', '#\u{FE0F}1', '#1'],
  ['emoji presentation selector separated from its keycap', '1\u{FE0F}\u{200B}\u{20E3}', '1\u{20E3}'],
  ['emoji presentation selector after an emoji shown in colour', 'Ops \u{1F680}\u{FE0F}', 'Ops \u{1F680}'],
  ['ideographic variation selector after a Latin letter', 'a\u{E0100}b', 'ab'],
  ['emoji presentation selector after an ideograph', '\u845B\uFE0F', '\u845B'],
  ['ideographic variation selector after an emoji', '\u2764\u{E0100}', '\u2764'],
  ['second of two presentation selectors', '\u2764\uFE0F\uFE0F', '\u2764\uFE0F'],
  ['second of two ideographic variation selectors', '\u845B\u{E0100}\u{E0101}', '\u845B\u{E0100}'],
  ['variation selector of another kind after an emoji', '\u2764\uFE0D', '\u2764'],
  ['code point before the ideographic selectors after an ideograph', '\u845B\u{E00FF}', '\u845B'],
  ['code point after the ideographic selectors after an ideograph', '\u845B\u{E01F0}', '\u845B'],
  ['presentation selector separated from its emoji by a removed character', '\u2764\u200B\uFE0F', '\u2764'],
  ['presentation selector at the start of a name', '\uFE0FAlice', 'Alice'],
  ['bidi override hidden inside a name', 'Al\u202Eice\u202C', 'Alice'],
  ['Arabic letter mark between two words', 'Alice\u061C Bob', 'Alice Bob'],
  ['tag characters spelling text inside a name', 'Ali\u{E0062}\u{E006F}\u{E0062}ce', 'Alice'],
  [
    'flag tag sequence loses its tag characters and keeps the base flag',
    '\u{1F3F4}\u{E0067}\u{E0062}\u{E0065}\u{E006E}\u{E0067}\u{E007F}',
    '\u{1F3F4}',
  ],
  ['name made only of removed characters', '\u061C\u200B\u202E\u{E0001}\u3164\u034F\uFE0F\u{E0100}', ''],
];

describe('sanitizeDisplayName format characters', () => {
  it.each(REMOVED_CASES)('removes %s inside a name, at its edges and on its own', (_, char) => {
    expect(sanitizeDisplayName(`Ali${char}ce`)).toBe('Alice');
    expect(sanitizeDisplayName(`${char}Alice${char}`)).toBe('Alice');
    expect(sanitizeDisplayName(`${char}${char}`)).toBe('');
    expect(isValidContactName(char)).toBe(false);
  });

  it.each(KEPT_CASES)('keeps %s', (_, name) => {
    expect(sanitizeDisplayName(name)).toBe(name);
    expect(isValidContactName(name)).toBe(true);
  });

  it.each(CHANGED_CASES)('%s', (_, name, expected) => {
    expect(sanitizeDisplayName(name)).toBe(expected);
    expect(isValidContactName(name)).toBe(expected.length > 0);
  });

  it('gives the same result for names that differ only in removed characters', () => {
    const plain = sanitizeDisplayName('Alice');

    expect(sanitizeDisplayName('Al\u061Cice')).toBe(plain);
    expect(sanitizeDisplayName('Alice\u{E0041}')).toBe(plain);
    expect(sanitizeDisplayName('\u2067Alice\u2069')).toBe(plain);
  });

  it('returns the same string when applied twice', () => {
    const names = [
      ...REMOVED_CASES.flatMap(([, char]) => [`Ali${char}ce`, `${char}Alice${char}`, `${char}${char}`]),
      ...KEPT_CASES.map(([, name]) => name),
      ...CHANGED_CASES.map(([, name]) => name),
    ];

    for (const name of names) {
      const sanitized = sanitizeDisplayName(name);

      expect(sanitizeDisplayName(sanitized)).toBe(sanitized);
    }
  });
});

const JOINER_REMOVED_CASES: [title: string, name: string, expected: string][] = [
  ['joiners with nothing else', '\u{200C}\u{200D}', ''],
  ['joiners at the edges', '\u{200D} Alice \u{200C}', 'Alice'],
  ['joiners at the edges next to removed characters', '\u{200B}\u{200D} Alice \u{200C}\u{61C}', 'Alice'],
  ['ZWJ between Latin letters', 'Al\u{200D}ice', 'Alice'],
  ['ZWNJ between Latin letters', 'Al\u{200C}ice', 'Alice'],
  ['both joiners between Latin letters', 'Al\u{200C}\u{200D}ice', 'Alice'],
  [
    'ZWJ between Cyrillic letters',
    '\u{410}\u{43B}\u{200D}\u{438}\u{441}\u{430}',
    '\u{410}\u{43B}\u{438}\u{441}\u{430}',
  ],
  ['ZWJ before a space', 'Team\u{200D} 1', 'Team 1'],
  ['ZWJ between digits', '1\u{200D}2', '12'],
  ['ZWJ between ideographs', '\u{738B}\u{200D}\u{5C0F}\u{660E}', '\u{738B}\u{5C0F}\u{660E}'],
  ['ZWJ between joining Arabic letters', '\u{645}\u{6CC}\u{200D}\u{62E}', '\u{645}\u{6CC}\u{62E}'],
  [
    'ZWNJ after a right-joining Arabic letter',
    '\u{6A9}\u{627}\u{631}\u{200C}\u{647}\u{627}',
    '\u{6A9}\u{627}\u{631}\u{647}\u{627}',
  ],
  ['ZWJ between an emoji and a letter', '\u{1F680}\u{200D}A', '\u{1F680}A'],
  ['ZWJ between a letter and an emoji', 'A\u{200D}\u{1F680}', 'A\u{1F680}'],
  ['ZWNJ between emoji', '\u{1F468}\u{200C}\u{1F469}', '\u{1F468}\u{1F469}'],
  ['ZWJ between a Bengali letter other than ra and a virama', '\u{995}\u{200D}\u{9CD}\u{9AF}', '\u{995}\u{9CD}\u{9AF}'],
  ['ZWJ between ra and the virama of another script', '\u{9B0}\u{200D}\u{CCD}', '\u{9B0}\u{CCD}'],
  ['ZWNJ between a Bengali ra and a virama', '\u{9B0}\u{200C}\u{9CD}\u{9AF}', '\u{9B0}\u{9CD}\u{9AF}'],
  ['ZWJ between a Bengali ra and a letter', '\u{9B0}\u{200D}x', '\u{9B0}x'],
  ['both of two joiners between a Bengali ra and a virama', '\u{9B0}\u{200D}\u{200D}\u{9CD}', '\u{9B0}\u{9CD}'],
  ['second of two joiners after a virama', '\u{915}\u{94D}\u{200D}\u{200D}\u{937}', '\u{915}\u{94D}\u{200D}\u{937}'],
];

const JOINER_KEPT_CASES: [title: string, name: string][] = [
  ['ZWNJ between joining Arabic letters', '\u{645}\u{6CC}\u{200C}\u{62E}\u{648}\u{627}\u{647}\u{645}'],
  ['ZWNJ after an Arabic letter with a mark', '\u{645}\u{6CC}\u{651}\u{200C}\u{62E}'],
  ['ZWJ after a Devanagari virama', '\u{915}\u{94D}\u{200D}\u{937}'],
  ['ZWNJ after a Devanagari virama', '\u{915}\u{94D}\u{200C}\u{937}'],
  ['ZWJ after a Sinhala virama', '\u{DC1}\u{DCA}\u{200D}\u{DBB}\u{DD3}'],
  ['ZWJ between a Bengali ra and a virama', '\u{9B0}\u{200D}\u{9CD}\u{9AF}\u{9BE}\u{99A}\u{9C7}\u{9B2}'],
  ['ZWJ between a Kannada ra and a virama', '\u{CB0}\u{200D}\u{CCD}\u{CAF}'],
  ['ZWJ in an emoji family', '\u{1F468}\u{200D}\u{1F469}\u{200D}\u{1F467}'],
  ['ZWJ after a skin tone', '\u{1F469}\u{1F3FD}\u{200D}\u{1F4BB}'],
  ['ZWJ in the rainbow flag', '\u{1F3F3}\u{FE0F}\u{200D}\u{1F308}'],
  ['ZWJ in the heart on fire', '\u{2764}\u{FE0F}\u{200D}\u{1F525}'],
  ['ZWJ between a skin tone and a gender sign', '\u{26F9}\u{1F3FD}\u{200D}\u{2642}\u{FE0F}'],
];

const JOINER_KEPT_AFTER_NFC_CASES: [title: string, name: string, expected: string][] = [
  ['moved in front of another mark', '\u{915}\u{951}\u{94D}\u{200D}\u{937}', '\u{915}\u{94D}\u{951}\u{200D}\u{937}'],
  ['composed into a vowel sign', '\u{DC1}\u{DD9}\u{DCA}\u{200D}\u{DBB}', '\u{DC1}\u{DDA}\u{200D}\u{DBB}'],
];

describe('sanitizeDisplayName joiners', () => {
  it.each(JOINER_REMOVED_CASES)('removes %s', (_, name, expected) => {
    expect(sanitizeDisplayName(name)).toBe(expected);
    expect(sanitizeDisplayName(expected)).toBe(expected);
  });

  it.each(JOINER_KEPT_CASES)('keeps %s', (_, name) => {
    expect(sanitizeDisplayName(name)).toBe(name);
  });

  it.each(JOINER_KEPT_AFTER_NFC_CASES)('keeps a joiner after a virama %s by NFC', (_, name, expected) => {
    expect(sanitizeDisplayName(name)).toBe(expected);
    expect(sanitizeDisplayName(expected)).toBe(expected);
  });

  it('trims joiners mixed with spaces at the end of a name', () => {
    expect(sanitizeDisplayName('\u{915}\u{94D}\u{200D} \u{200D} ')).toBe('\u{915}\u{94D}');
    expect(sanitizeDisplayName(' \u{200D} \u{200C}\u{200D} ')).toBe('');
  });

  it.each([
    ['spaces', ' '],
    ['joiners', '\u{200D}'],
  ])('handles a long run of %s inside a name in linear time', (_, char) => {
    const RUN_LENGTH = 200_000;
    // Takes milliseconds; a quadratic rule would need more than a minute
    const MAX_DURATION_MS = 5_000;

    const startedAt = performance.now();
    sanitizeDisplayName(`a${char.repeat(RUN_LENGTH)}b`);

    expect(performance.now() - startedAt).toBeLessThan(MAX_DURATION_MS);
  });

  it('looks at the characters around a joiner after other invisible characters are removed', () => {
    expect(sanitizeDisplayName('\u{645}\u{6CC}\u{200B}\u{200C}\u{62E}')).toBe('\u{645}\u{6CC}\u{200C}\u{62E}');
  });
});

describe('sanitizeDisplayName over every Unicode code point', () => {
  // The sweep takes a few seconds on an idle machine; the margin keeps the
  // hook from timing out on a runner that is busy with other jobs.
  const SWEEP_TIMEOUT = 60_000;
  const LAST_CODE_POINT = 0x10ffff;
  const FIRST_SURROGATE = 0xd800;
  const LAST_SURROGATE = 0xdfff;
  const FIRST_IDEOGRAPHIC_SELECTOR = 0xe0100;
  const LAST_IDEOGRAPHIC_SELECTOR = 0xe01ef;
  const ZWNJ = '\u{200C}';
  const ZWJ = '\u{200D}';
  // Sizes of the sets in the Unicode Character Database 18.0.0
  const VIRAMA_COUNT = 69;
  // Sinhala vowel signs that decompose into a sequence ending with a virama
  const COMPOSED_VIRAMAS = ['U+0DDA', 'U+0DDD'];
  const DUAL_JOINING_COUNT = 178;
  const RIGHT_JOINING_COUNT = 90;
  const TEXT_SELECTOR = '\u{FE0E}';
  const EMOJI_SELECTOR = '\u{FE0F}';
  const PRESENTATION_SELECTORS = [TEXT_SELECTOR, EMOJI_SELECTOR];
  const KEYCAP = '\u{20E3}';
  const IDEOGRAPHIC_SELECTORS = [FIRST_IDEOGRAPHIC_SELECTOR, LAST_IDEOGRAPHIC_SELECTOR].map((c) =>
    String.fromCodePoint(c),
  );
  const EMOJI_BASE = '\u2764';
  const IDEOGRAPH_BASE = '\u845B';
  const ARABIC_DUAL_JOINING_BASE = '\u{628}';

  const LINE_BREAKING = /^[\p{Cc}\p{Zl}\p{Zp}]$/u;
  const REMOVABLE = /^[\p{Cf}\p{Default_Ignorable_Code_Point}]$/u;
  const RESIDUE = /[\p{Cf}\p{Default_Ignorable_Code_Point}\p{Cc}\p{Zl}\p{Zp}]/u;
  const EMOJI = /^\p{Emoji}$/u;
  const EMOJI_PRESENTATION = /^\p{Emoji_Presentation}$/u;
  const KEYCAP_BASE = /^[0-9#*]$/;
  const UNIFIED_IDEOGRAPH = /^\p{Unified_Ideograph}$/u;
  const EMOJI_ELEMENT = /^\p{Extended_Pictographic}$/u;

  // Failures are collected as code point labels and asserted once per rule: an
  // `expect` per code point would take minutes.
  let sweptCount = 0;
  const residue: string[] = [];
  const unexpected: string[] = [];
  const unstable: string[] = [];
  const wrongSelectors: string[] = [];
  const keptAfterBase: string[] = [];
  const wrongEmojiJoiners: string[] = [];
  const composedViramas: string[] = [];
  let viramaCount = 0;
  let arabicBeforeCount = 0;
  let arabicAfterCount = 0;

  beforeAll(() => {
    for (let codePoint = 0; codePoint <= LAST_CODE_POINT; codePoint++) {
      // A lone surrogate is not a character
      if (codePoint >= FIRST_SURROGATE && codePoint <= LAST_SURROGATE) continue;

      const char = String.fromCodePoint(codePoint);
      const name = `a${char}b`;
      const sanitized = sanitizeDisplayName(name);
      sweptCount++;

      if (RESIDUE.test(sanitized)) residue.push(formatCodePoint(codePoint));

      if (sanitized !== name) {
        const isRemovable = REMOVABLE.test(char);

        let expected = name.normalize('NFC');
        if (LINE_BREAKING.test(char)) expected = 'a b';
        else if (isRemovable) expected = 'ab';

        if (sanitized !== expected) unexpected.push(formatCodePoint(codePoint));
        if (sanitizeDisplayName(sanitized) !== sanitized) unstable.push(formatCodePoint(codePoint));

        if (isRemovable) {
          // After an emoji or an ideograph the character goes as well, unless
          // it is the selector that belongs to that base.
          const isIdeographicSelector =
            codePoint >= FIRST_IDEOGRAPHIC_SELECTOR && codePoint <= LAST_IDEOGRAPHIC_SELECTOR;
          const afterEmoji = PRESENTATION_SELECTORS.includes(char) ? `${EMOJI_BASE}${char}b` : `${EMOJI_BASE}b`;
          const afterIdeograph = isIdeographicSelector ? `${IDEOGRAPH_BASE}${char}b` : `${IDEOGRAPH_BASE}b`;

          if (
            sanitizeDisplayName(`${EMOJI_BASE}${char}b`) !== afterEmoji ||
            sanitizeDisplayName(`${IDEOGRAPH_BASE}${char}b`) !== afterIdeograph
          ) {
            keptAfterBase.push(formatCodePoint(codePoint));
          }
        }
      }

      const isVirama = sanitizeDisplayName(`a${char}${ZWJ}b`).includes(ZWJ);
      if (isVirama && char.normalize('NFD') !== char) composedViramas.push(formatCodePoint(codePoint));
      else if (isVirama) viramaCount++;
      else if (sanitizeDisplayName(`a${char}${ZWNJ}${ARABIC_DUAL_JOINING_BASE}`).includes(ZWNJ)) arabicBeforeCount++;
      if (sanitizeDisplayName(`${ARABIC_DUAL_JOINING_BASE}${ZWNJ}${char}b`).includes(ZWNJ)) arabicAfterCount++;

      const isEmojiElement = EMOJI_ELEMENT.test(char);
      // The rule sees decomposed text: U+21AE is the pictographic U+2194 and a mark
      const [firstDecomposed = ''] = char.normalize('NFD');
      const startsWithEmojiElement = EMOJI_ELEMENT.test(firstDecomposed);
      if (
        sanitizeDisplayName(`a${char}${ZWJ}${EMOJI_BASE}`).includes(ZWJ) !== (isEmojiElement || isVirama) ||
        sanitizeDisplayName(`${EMOJI_BASE}${ZWJ}${char}b`).includes(ZWJ) !== startsWithEmojiElement
      ) {
        wrongEmojiJoiners.push(formatCodePoint(codePoint));
      }

      const isKeycapBase = KEYCAP_BASE.test(char);
      const hasTextForm = EMOJI.test(char) && !isKeycapBase;
      const hasEmojiForm = hasTextForm && !EMOJI_PRESENTATION.test(char);
      const isIdeograph = UNIFIED_IDEOGRAPH.test(char);
      const selectorCases: [sequence: string, selector: string, isKept: boolean][] = [
        [`a${char}${TEXT_SELECTOR}b`, TEXT_SELECTOR, hasTextForm],
        [`a${char}${TEXT_SELECTOR}${KEYCAP}b`, TEXT_SELECTOR, hasTextForm],
        [`a${char}${EMOJI_SELECTOR}b`, EMOJI_SELECTOR, hasEmojiForm],
        [`a${char}${EMOJI_SELECTOR}${KEYCAP}b`, EMOJI_SELECTOR, hasEmojiForm || isKeycapBase],
        ...IDEOGRAPHIC_SELECTORS.map((selector): [string, string, boolean] => [
          `a${char}${selector}b`,
          selector,
          isIdeograph,
        ]),
      ];
      if (
        selectorCases.some(
          ([sequence, selector, isKept]) => sanitizeDisplayName(sequence).includes(selector) !== isKept,
        )
      ) {
        wrongSelectors.push(formatCodePoint(codePoint));
      }
    }
  }, SWEEP_TIMEOUT);

  it('covers every code point except surrogates', () => {
    expect(sweptCount).toBe(LAST_CODE_POINT + 1 - (LAST_SURROGATE - FIRST_SURROGATE + 1));
  });

  it('leaves no format, default-ignorable, control or separator code point between Latin letters', () => {
    expect(residue).toEqual([]);
  });

  it('changes a name only by removing a format character, replacing a line-breaking one or normalizing to NFC', () => {
    expect(unexpected).toEqual([]);
  });

  it('returns the same string when applied twice', () => {
    expect(unstable).toEqual([]);
  });

  it('keeps a selector only after a base whose form it changes', () => {
    expect(wrongSelectors).toEqual([]);
  });

  it('removes every format character after an emoji or an ideograph except the selector of that base', () => {
    expect(keptAfterBase).toEqual([]);
  });

  it('keeps a joiner after every virama and after nothing else before a Latin letter', () => {
    expect(viramaCount).toBe(VIRAMA_COUNT);
    expect(composedViramas).toEqual(COMPOSED_VIRAMAS);
  });

  it('keeps ZWNJ after every dual-joining Arabic letter and before every dual- or right-joining one', () => {
    expect(arabicBeforeCount).toBe(DUAL_JOINING_COUNT);
    expect(arabicAfterCount).toBe(DUAL_JOINING_COUNT + RIGHT_JOINING_COUNT);
  });

  it('keeps ZWJ next to an emoji only when the other side is a pictographic character or a virama', () => {
    expect(wrongEmojiJoiners).toEqual([]);
  });
});

describe('getNameComparisonKey', () => {
  it.each([
    ['a text presentation selector after a digit', 'Alice 1', 'Alice 1\u{FE0E}'],
    ['a text presentation selector after an emoji', '\u{1F680}', '\u{1F680}\u{FE0E}'],
    ['a joiner between emoji', '\u{1F680}\u{1F680}', '\u{1F680}\u{200D}\u{1F680}'],
    ['an ideographic variation selector', '\u{845B}', '\u{845B}\u{E01EF}'],
    ['a doubled space', 'Alice 1', 'Alice  1'],
    ['a no-break space', 'Alice 1', 'Alice\u{A0}1'],
    ['letter case', 'Alice', 'aLICE'],
    ['the Unicode form', '\u{E9}', 'e\u{301}'],
  ])('is the same for names that differ only in %s', (_, name, other) => {
    expect(getNameComparisonKey(other)).toBe(getNameComparisonKey(name));
  });

  it('differs for names that differ in a visible character', () => {
    expect(getNameComparisonKey('Alice 1')).not.toBe(getNameComparisonKey('Alice 2'));
    expect(getNameComparisonKey('Alice 1')).not.toBe(getNameComparisonKey('Alice1'));
  });
});

describe('includes', () => {
  const PERSIAN_WITH_ZWNJ = '\u{6A9}\u{627}\u{631}\u{200C}\u{647}\u{627}';

  it('ignores invisible characters in the value and in the query', () => {
    expect(includes('Al\u{200D}ice', 'alice')).toBe(true);
    expect(includes('Alice', 'al\u{200D}ice')).toBe(true);
    expect(includes(sanitizeDisplayName(PERSIAN_WITH_ZWNJ), PERSIAN_WITH_ZWNJ)).toBe(true);
    expect(includesMultiple(['Bob', 'Al\u{200D}ice'], 'alice')).toBe(true);
  });

  it('does not trim the query', () => {
    expect(includes('Alice', 'alice ')).toBe(false);
    expect(includes('Alice Bob', 'alice ')).toBe(true);
  });
});

describe('isStringsMatchQuery', () => {
  it('ignores format characters in the strings and in the query', () => {
    expect(isStringsMatchQuery('alice', ['Bob', 'Al\u{200D}ice'])).toBe(true);
    expect(isStringsMatchQuery('al\u{200D}ice', ['Bob', 'Alice'])).toBe(true);
    expect(isStringsMatchQuery('carol', ['Bob', 'Al\u{200D}ice'])).toBe(false);
  });

  it('does not trim the query', () => {
    expect(isStringsMatchQuery('alice ', ['Alice'])).toBe(false);
  });

  it('matches everything for an empty query', () => {
    expect(isStringsMatchQuery('', ['Alice'])).toBe(true);
    expect(isStringsMatchQuery('', [''])).toBe(true);
  });
});

describe('isValidContactName', () => {
  it('returns true for regular name', () => {
    expect(isValidContactName('Alice')).toBe(true);
  });

  it('returns false for empty string', () => {
    expect(isValidContactName('')).toBe(false);
  });

  it('returns false for whitespace-only string', () => {
    expect(isValidContactName('   ')).toBe(false);
  });

  it('returns false for invisible-characters-only string', () => {
    expect(isValidContactName('\u200B\uFEFF\u200C')).toBe(false);
  });

  it('returns true for name that has visible content after sanitization', () => {
    expect(isValidContactName('  \uFEFFAlice\u200B  ')).toBe(true);
  });
});

describe('shared/lib/onChainUtils/strings', () => {
  describe('formatSectionAndMethod', () => {
    test('should make capital and add :', () => {
      expect(formatSectionAndMethod('system', 'remark')).toEqual('System: Remark');
    });

    test('split camel case for method', () => {
      expect(formatSectionAndMethod('proxy', 'addProxy')).toEqual('Proxy: Add proxy');
    });

    test('split camel case for section and method', () => {
      expect(formatSectionAndMethod('simpleProxy', 'addProxy')).toEqual('Simple proxy: Add proxy');
    });

    test('split camel case string into parts divided by space', () => {
      expect(splitCamelCaseString('SudoBalances')).toEqual('Sudo Balances');
    });
  });
});
