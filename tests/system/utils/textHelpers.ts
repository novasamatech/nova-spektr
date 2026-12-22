import { type Locator, expect } from '@playwright/test';

const EXACT_TEXT_TIMEOUT_MS = 15_000;

/**
 * Code points of a string, for readable assertion messages about invisible
 * characters.
 */
export const codePoints = (value: string): string =>
  [...value].map((char) => `U+${char.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')}`).join(' ');

/** Asserts a locator's text equals `expected` code point for code point. */
export async function expectExactText(locator: Locator, expected: string): Promise<void> {
  await expect
    .poll(async () => codePoints((await locator.textContent()) ?? ''), { timeout: EXACT_TEXT_TIMEOUT_MS })
    .toBe(codePoints(expected));
}
