import { type Locator } from '@playwright/test';

/**
 * Buttons and menu items with an icon get the icon name in front of their
 * accessible name ("add Add contact", "renameUnderline Rename"), so they are
 * matched by the end of the name.
 */
export const endsWithName = (text: string): RegExp => new RegExp(`${text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`);

/**
 * Lets an opening dialog finish its fade-in, so screenshots show it at full
 * opacity.
 */
export async function waitForAnimations(target: Locator): Promise<void> {
  await target.evaluate((element) =>
    Promise.all(element.getAnimations({ subtree: true }).map((animation) => animation.finished)),
  );
}
