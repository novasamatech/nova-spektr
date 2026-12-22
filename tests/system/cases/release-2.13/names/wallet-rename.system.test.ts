import { DashboardPageElements } from '../../../pages/_elements/DashboardPageElements';
import { BaseDashboardPage } from '../../../pages/dashboardPage/BaseDashboardPage';
import { expect, setupTestMetadata, test } from '../../../utils/baseRegularFixture';
import { type NamesWallet, DEV_ACCOUNTS, namesState, readStoredWalletNames } from '../../../utils/namesReleaseFixture';
import { captureEvidence, describeReleaseCase } from '../../../utils/releaseEvidence';
import { seedAndBoot } from '../../../utils/seedApp';
import { codePoints } from '../../../utils/textHelpers';

const PR = '#6086';

const ZWJ = '\u{200D}';

test.describe('Release 2.13 — wallet rename uniqueness', { tag: ['@release-2.13'] }, () => {
  test.beforeEach(async () => {
    await setupTestMetadata('Wallets', 'Display names (#6086)');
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

    const treasury: NamesWallet = { id: 42, name: 'Treasury', account: DEV_ACCOUNTS.ferdie, kind: 'vault' };
    await seedAndBoot(
      page,
      namesState([
        treasury,
        { id: 44, name: 'Alice', account: DEV_ACCOUNTS.alice, kind: 'vault' },
        { id: 45, name: 'Alice Bob', account: DEV_ACCOUNTS.bob, kind: 'vault' },
      ]),
    );

    const walletModal = await new BaseDashboardPage(page, new DashboardPageElements()).openWalletManagement();
    await walletModal.openRename(treasury.name);
    const nameError = walletModal.walletNameExistsError();

    const duplicates: [string, string][] = [
      ['joiner between letters', `Al${ZWJ}ice`],
      ['upper case', 'ALICE'],
      ['doubled inner space', 'Alice  Bob'],
    ];
    for (const [label, name] of duplicates) {
      await walletModal.submitRename(name);
      await expect(nameError, `"${codePoints(name)}" (${label}) must be refused`).toBeVisible();
      await captureEvidence(page, testInfo, `Refused: ${label} (${codePoints(name)})`);
    }

    expect(await readStoredWalletNames(page)).toEqual({ 42: 'Treasury', 44: 'Alice', 45: 'Alice Bob' });

    await walletModal.submitRename(treasury.name);
    await expect(walletModal.renameDialog()).toBeHidden();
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
    await seedAndBoot(page, namesState([{ id: 42, name: storedName, account: DEV_ACCOUNTS.ferdie, kind: 'vault' }]));

    const walletModal = await new BaseDashboardPage(page, new DashboardPageElements()).openWalletManagement();
    // The search runs over the shown (clean) name, so part of it finds the wallet.
    await walletModal.openRename('asury');
    await captureEvidence(page, testInfo, `Rename dialog for the wallet stored as ${codePoints(storedName)}`);

    await walletModal.submitRename(storedName);
    await expect(page.getByText(walletModal.pageElements.walletRenamedToast, { exact: true })).toBeVisible();
    await expect(walletModal.renameDialog()).toBeHidden();
    await captureEvidence(page, testInfo, 'Saved: "Wallet renamed"');

    await expect
      .poll(async () => codePoints((await readStoredWalletNames(page))[42] ?? ''))
      .toBe(codePoints('Treasury'));
  });
});
