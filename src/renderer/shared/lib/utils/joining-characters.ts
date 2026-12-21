/**
 * Character sets that decide whether a zero width joiner or non-joiner changes
 * how the text around it is drawn. Regular expressions have no property for
 * them, so they are listed here from the Unicode Character Database 18.0.0.
 * Each constant is the inside of a regular expression character class.
 *
 * The address book backend has the same tables and the same joiner rule; change
 * both together.
 */

/** Canonical_Combining_Class = 9 in DerivedCombiningClass.txt */
export const VIRAMAS =
  '\u{94D}\u{9CD}\u{A4D}\u{ACD}\u{B4D}\u{BCD}\u{C4D}\u{CCD}\u{D3B}\u{D3C}\u{D4D}\u{DCA}\u{E3A}\u{EBA}\u{F84}' +
  '\u{1039}\u{103A}\u{1714}\u{1715}\u{1734}\u{17D2}\u{1A60}\u{1B44}\u{1BAA}\u{1BAB}\u{1BF2}\u{1BF3}\u{2D7F}' +
  '\u{A806}\u{A82C}\u{A8C4}\u{A953}\u{A9C0}\u{AAF6}\u{ABED}\u{10A3F}\u{11046}\u{11070}\u{1107F}\u{110B9}\u{11133}' +
  '\u{11134}\u{111C0}\u{11235}\u{112EA}\u{1134D}\u{113CE}-\u{113D0}\u{11442}\u{114C2}\u{115BF}\u{1163F}\u{116B6}' +
  '\u{1172B}\u{11839}\u{1193D}\u{1193E}\u{119E0}\u{11A34}\u{11A47}\u{11A99}\u{11C3F}\u{11D44}\u{11D45}\u{11D97}' +
  '\u{11F41}\u{11F42}\u{1612F}';

/** Arabic letters with Joining_Type = D in ArabicShaping.txt */
export const ARABIC_DUAL_JOINING_LETTERS =
  '\u{620}\u{626}\u{628}\u{62A}-\u{62E}\u{633}-\u{63F}\u{641}-\u{647}\u{649}\u{64A}\u{66E}\u{66F}\u{678}-\u{687}' +
  '\u{69A}-\u{6BF}\u{6C1}\u{6C2}\u{6CC}\u{6CE}\u{6D0}\u{6D1}\u{6FA}-\u{6FC}\u{6FF}\u{750}-\u{758}\u{75C}-\u{76A}' +
  '\u{76D}-\u{770}\u{772}\u{775}-\u{777}\u{77A}-\u{77F}\u{886}\u{889}-\u{88D}\u{88F}\u{8A0}-\u{8A9}\u{8AF}\u{8B0}' +
  '\u{8B3}-\u{8B8}\u{8BA}-\u{8C8}\u{10EC3}\u{10EC4}\u{10EC6}\u{10EC7}';

/** Arabic letters with Joining_Type = R in ArabicShaping.txt */
export const ARABIC_RIGHT_JOINING_LETTERS =
  '\u{622}-\u{625}\u{627}\u{629}\u{62F}-\u{632}\u{648}\u{671}-\u{673}\u{675}-\u{677}\u{688}-\u{699}\u{6C0}' +
  '\u{6C3}-\u{6CB}\u{6CD}\u{6CF}\u{6D2}\u{6D3}\u{6D5}\u{6EE}\u{6EF}\u{759}-\u{75B}\u{76B}\u{76C}\u{771}\u{773}' +
  '\u{774}\u{778}\u{779}\u{870}-\u{882}\u{88E}\u{8AA}-\u{8AC}\u{8AE}\u{8B1}\u{8B2}\u{8B9}\u{10EC2}';
