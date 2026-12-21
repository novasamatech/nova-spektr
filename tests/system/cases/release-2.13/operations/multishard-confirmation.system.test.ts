import { expect, test } from '../../../utils/baseRegularFixture';
import { captureEvidence, describeReleaseCase } from '../../../utils/releaseEvidence';

import {
  FUNDED_ACCOUNT_IDS,
  WESTEND_ASSET_HUB_HOST,
  connectWestendAssetHub,
  disabledConnectionsExcept,
  routeAccountsIndexer,
  toWestendAddress,
} from './operationsLiveChain';
import {
  SIGN_BUTTON,
  WESTEND_ASSET_HUB_ID,
  baseAccountRow,
  bootWithSeed,
  navigateInApp,
  seedAccount,
  vaultWallet,
} from './operationsSeed';

/**
 * #6090: a multishard confirmation holds one item per shard — that shard's
 * transaction and signer — so it lists every account and a fee per account
 * instead of one entry for all shards.
 *
 * "Change rewards destination" from the Staking page with two accounts of one
 * Polkadot Vault wallet selected (the multishard shape). Live Westend Asset
 * Hub: the two accounts are stashes with an active stake there, used read-only
 * (nothing is signed).
 *
 * Not Unstake: its multishard form caps the amount at the smallest stake, and
 * that minimum starts from '0', so the range is always 0 – 0 and the form never
 * continues (pre-existing, `staking-unstake/model/form-model-shards.ts`).
 */

const VAULT_WALLET_ID = 7601;
const VAULT_NAME = 'R213 Multishard Vault';
const STAKING_NETWORK_KEY = 'staking_network';

/**
 * Westend Asset Hub stashes (stash = controller) with an active stake at the
 * time of writing.
 */
const STAKER_ACCOUNT_IDS = [
  '0x9cb6d960169c0539e4732911a51c5939d83a9e524d71f4cd8553393b84bcd360',
  '0xe4485f31d7848a3f4540dac93d8c056e7cb18b534fbab0c8367a81e1b85e464a',
] as const;
const SHARD_NAMES = ['R213 Shard One', 'R213 Shard Two'];

const shardRow = (accountId: string, index: number) => ({
  id: `${VAULT_WALLET_ID} ${accountId} ${WESTEND_ASSET_HUB_ID}`,
  accountId,
  chainId: WESTEND_ASSET_HUB_ID,
  walletId: VAULT_WALLET_ID,
  name: SHARD_NAMES[index]!,
  nameType: 'custom',
  type: 'chain',
  accountType: 'chain',
  keyType: 'staking',
  derivationPath: `//westend//staking//${index}`,
  signingType: 'signing_pv',
  cryptoType: 0,
});

test.describe('Release 2.13 — one confirmation item per shard (#6090)', { tag: ['@release-2.13'] }, () => {
  test('multishard rewards-destination confirmation lists every account and the total fee', async ({
    page,
  }, testInfo) => {
    test.setTimeout(400_000);
    describeReleaseCase(testInfo, {
      id: 'R213-B07',
      pr: '#6090',
      expected:
        'Changing the rewards destination for two selected accounts of one Polkadot Vault wallet confirms with one entry per account: the Account row counts 2 and lists both accounts, with the per-transaction fee and a "Total network fee" for both.',
    });

    // Preconditions are read from the chain, so a drained stash fails here rather than in the UI.
    const api = await connectWestendAssetHub();
    for (const stash of STAKER_ACCOUNT_IDS) {
      const ledger = await api.query.staking.ledger(stash);
      expect(ledger.isSome && ledger.unwrap().active.toBigInt() > 10n ** 12n, `${stash} has an active stake`).toBe(
        true,
      );
    }
    await api.disconnect();

    const root = await seedAccount('r213-b07-root');

    await page.addInitScript(({ key, value }) => window.localStorage.setItem(key, JSON.stringify(value)), {
      key: STAKING_NETWORK_KEY,
      value: WESTEND_ASSET_HUB_ID,
    });
    await routeAccountsIndexer(page, []);
    await bootWithSeed(page, {
      wallets: [vaultWallet(VAULT_WALLET_ID, VAULT_NAME)],
      accounts: [
        baseAccountRow(VAULT_WALLET_ID, { accountId: root.accountId, name: VAULT_NAME }),
        ...STAKER_ACCOUNT_IDS.map(shardRow),
      ],
      connections: await disabledConnectionsExcept(),
      allowedRpcHosts: [WESTEND_ASSET_HUB_HOST],
    });
    await navigateInApp(page, '#/staking');

    for (const name of SHARD_NAMES) {
      const row = page
        .locator('li, [role="row"], div')
        .filter({ hasText: name })
        .filter({ has: page.getByRole('checkbox') })
        .last();
      await expect(row).toBeVisible({ timeout: 120_000 });
      await row.getByRole('checkbox').check();
    }
    await captureEvidence(page, testInfo, 'Staking page: two staking accounts of the Vault wallet selected');

    await page.getByText('Manage stake').click();
    await page.getByText('Change rewards destination', { exact: true }).click();

    const dialog = page.getByRole('dialog');
    // "Restake rewards" builds no transaction for shards (its empty destination fails the
    // address check in staking-payee/model/flow-shards.ts), so the fee never loads; pay out
    // to an outside address instead.
    const payoutAddress = toWestendAddress(FUNDED_ACCOUNT_IDS[2]);
    await dialog.getByText('Transferable rewards', { exact: true }).click();
    await dialog.getByPlaceholder('Payout account address').fill(payoutAddress);
    await page.getByRole('option', { name: payoutAddress }).click();
    await expect(dialog.getByText('Network fee per account')).toBeVisible({ timeout: 60_000 });
    const continueButton = dialog.getByRole('button', { name: 'Continue', exact: true });
    await expect(continueButton).toBeEnabled({ timeout: 90_000 });
    await continueButton.click();

    await expect(dialog.getByRole('button', { name: SIGN_BUTTON })).toBeVisible({ timeout: 60_000 });
    await expect(dialog.getByText('Total network fee')).toBeVisible();
    // The Account row counts the confirmation items; its button lists their accounts.
    const accountsButton = dialog.getByRole('button', { name: /^2(\s|$)/ });
    await expect(accountsButton).toBeVisible();
    await captureEvidence(page, testInfo, 'Multishard rewards-destination confirmation: 2 accounts, total fee');

    await accountsButton.click();
    const accountsModal = page.getByRole('dialog').filter({ hasText: 'Selected accounts' });
    await expect(accountsModal).toBeVisible();
    for (const name of SHARD_NAMES) {
      await expect(accountsModal.getByText(name).first()).toBeVisible();
    }
    await captureEvidence(page, testInfo, 'Accounts of the confirmation: one per shard', accountsModal);
  });
});
