import { type Page } from '@playwright/test';
import { step } from 'allure-js-commons';

import { TEST_IDS } from '@/shared/constants';
import { expect, setupTestMetadata, test } from '../../../utils/baseRegularFixture';
import {
  type SeedWallet,
  DEV_ACCOUNTS,
  UI_TEXT,
  blockChains,
  codePoints,
  endsWith,
  readStoredWalletNames,
  seedAppState,
  waitForAnimations,
} from '../../../utils/namesReleaseFixture';
import { captureEvidence, describeReleaseCase } from '../../../utils/releaseEvidence';

const PR = '#6086';

const ZWJ = '\u{200D}';

const renameDialog = (page: Page) =>
  page.getByRole('dialog').filter({ has: page.getByPlaceholder(UI_TEXT.renamePlaceholder) });

async function openRename(page: Page, walletName: string): Promise<void> {
  await step(`Open Rename for wallet "${walletName}"`, async () => {
    await page.getByTestId(TEST_IDS.COMMON.WALLET_BUTTON).click();
    await page.getByTestId(TEST_IDS.WALLET_MANAGEMENT.WALLET_SEARCH).fill(walletName);
    await page
      .getByTestId(TEST_IDS.WALLET_MANAGEMENT.WALLET_ITEM)
      .filter({ hasText: walletName })
      .first()
      // The actions button is a sibling of the wallet row button.
      .locator('..')
      .getByTestId(TEST_IDS.WALLET_MANAGEMENT.DROPDOWN_ACTIONS)
      .click();
    await page.getByRole('menuitem', { name: endsWith(UI_TEXT.renameAction) }).click();
    await renameDialog(page).getByPlaceholder(UI_TEXT.renamePlaceholder).waitFor();
    await waitForAnimations(renameDialog(page));
  });
}

async function submitName(page: Page, name: string): Promise<void> {
  await step(`Submit wallet name ${codePoints(name)}`, async () => {
    await renameDialog(page).getByPlaceholder(UI_TEXT.renamePlaceholder).fill(name);
    await renameDialog(page).getByRole('button', { name: UI_TEXT.renameSave, exact: true }).click();
  });
}

test.describe('Release 2.13 — wallet rename uniqueness', { tag: ['@release-2.13'] }, () => {
  test.beforeEach(async ({ page, baseURL }) => {
    await setupTestMetadata('Wallets', 'Display names (#6086)');
    await blockChains(page, baseURL);
  });

  test('renaming to a name that differs from another wallet only in format characters, case or spacing is refused', async ({
    page,
  }, testInfo) => {
    describeReleaseCase(testInfo, {
      id: 'R213-A05',
      pr: PR,
      expected:
        'With wallets "Alice" and "Alice Bob", renaming "Treasury" to "Al+ZWJ+ice", "ALICE" or "Alice  Bob" shows "This wallet name already exists"; submitting the unchanged "Treasury" is accepted.',
    });

    const treasury: SeedWallet = { id: 42, name: 'Treasury', account: DEV_ACCOUNTS.ferdie, kind: 'vault' };
    await seedAppState(page, {
      wallets: [
        treasury,
        { id: 44, name: 'Alice', account: DEV_ACCOUNTS.alice, kind: 'vault' },
        { id: 45, name: 'Alice Bob', account: DEV_ACCOUNTS.bob, kind: 'vault' },
      ],
    });

    await openRename(page, treasury.name);
    const nameError = renameDialog(page).getByText(UI_TEXT.walletNameExists, { exact: true });

    const duplicates: [string, string][] = [
      ['joiner between letters', `Al${ZWJ}ice`],
      ['upper case', 'ALICE'],
      ['doubled inner space', 'Alice  Bob'],
    ];
    for (const [label, name] of duplicates) {
      await submitName(page, name);
      await expect(nameError, `"${codePoints(name)}" (${label}) must be refused`).toBeVisible();
      await captureEvidence(page, testInfo, `Refused: ${label} (${codePoints(name)})`);
    }

    expect(await readStoredWalletNames(page)).toEqual({ 42: 'Treasury', 44: 'Alice', 45: 'Alice Bob' });

    await submitName(page, treasury.name);
    await expect(renameDialog(page)).toBeHidden();
    await captureEvidence(page, testInfo, 'Unchanged name "Treasury" accepted: the dialog closed');

    expect(await readStoredWalletNames(page)).toEqual({ 42: 'Treasury', 44: 'Alice', 45: 'Alice Bob' });
  });

  test('re-submitting a wallet name stored with a format character saves its clean form', async ({
    page,
  }, testInfo) => {
    describeReleaseCase(testInfo, {
      id: 'R213-A05b',
      pr: PR,
      expected:
        'A wallet stored (by an older version) as "Tre+ZWJ+asury" renamed to its own name "Tre+ZWJ+asury" is saved as "Treasury".',
    });

    const storedName = `Tre${ZWJ}asury`;
    await seedAppState(page, {
      wallets: [{ id: 42, name: storedName, account: DEV_ACCOUNTS.ferdie, kind: 'vault' }],
    });

    await openRename(page, 'asury');
    await captureEvidence(page, testInfo, `Rename dialog for the wallet stored as ${codePoints(storedName)}`);

    await submitName(page, storedName);
    await expect(page.getByText(UI_TEXT.walletRenamed, { exact: true })).toBeVisible();
    await expect(renameDialog(page)).toBeHidden();
    await captureEvidence(page, testInfo, 'Saved: "Wallet renamed"');

    await expect
      .poll(async () => codePoints((await readStoredWalletNames(page))[42] ?? ''))
      .toBe(codePoints('Treasury'));
  });
});
