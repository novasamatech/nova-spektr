import { cryptoWaitReady } from '@polkadot/util-crypto';

import { ConfirmationModalElements } from '../../../pages/_elements/ConfirmationModalElements';
import { StakingPageElements } from '../../../pages/_elements/StakingPageElements';
import { StakingPage } from '../../../pages/stakingPage/StakingPage';
import { expect, test } from '../../../utils/baseRegularFixture';
import { deriveSeedAccount } from '../../../utils/buildMultisigOperations';
import { CHAIN_IDS } from '../../../utils/chainIds';
import { disabledConnections } from '../../../utils/devChains';
import {
  FUNDED_ACCOUNT_IDS,
  LIVE_TIMEOUT,
  WESTEND_ASSET_HUB_HOST,
  WND,
  connectWestendAssetHub,
  routeAccountsIndexer,
  toWestendAddress,
} from '../../../utils/operationsLiveChain';
import { captureEvidence, describeReleaseCase } from '../../../utils/releaseEvidence';
import { seedAndBoot, vaultBaseAccountRow, vaultChainAccountRow, vaultWalletRow } from '../../../utils/seedApp';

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
// Persisted by `aggregates/staking-network`: the staking chain the Staking page opens on.
const STAKING_NETWORK_KEY = 'staking_network';

/**
 * Westend Asset Hub stashes (stash = controller) with an active stake at the
 * time of writing.
 */
const STAKER_ACCOUNT_IDS = [
  '0x9cb6d960169c0539e4732911a51c5939d83a9e524d71f4cd8553393b84bcd360',
  '0xe4485f31d7848a3f4540dac93d8c056e7cb18b534fbab0c8367a81e1b85e464a',
] as const;
const LIVE_DEPENDENCY =
  'Reads live Westend Asset Hub staking data and lets the app reach every dev chain before seeding; ' +
  "the Manage stake menu waits for the shards' stakes and can time out when those nodes are slow.";
const SHARD_NAMES = ['R213 Shard One', 'R213 Shard Two'];

const shardRow = (accountId: string, index: number) =>
  vaultChainAccountRow(VAULT_WALLET_ID, {
    accountId,
    name: SHARD_NAMES[index]!,
    chainId: CHAIN_IDS.westendAssetHub,
    keyType: 'staking',
    derivationPath: `//westend//staking//${index}`,
  });

test.describe('Release 2.13 — one confirmation item per shard (#6090)', { tag: ['@release-2.13'] }, () => {
  test('multishard rewards-destination confirmation lists every account and the total fee', async ({
    page,
  }, testInfo) => {
    test.setTimeout(LIVE_TIMEOUT.case);
    testInfo.annotations.push({ type: 'live-dependency', description: LIVE_DEPENDENCY });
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
      expect(ledger.isSome && ledger.unwrap().active.toBigInt() > WND, `${stash} has an active stake`).toBe(true);
    }
    await api.disconnect();

    await cryptoWaitReady();
    const root = deriveSeedAccount('r213-b07-root');

    await page.addInitScript(({ key, value }) => window.localStorage.setItem(key, JSON.stringify(value)), {
      key: STAKING_NETWORK_KEY,
      value: CHAIN_IDS.westendAssetHub,
    });
    await routeAccountsIndexer(page, []);
    await seedAndBoot(page, {
      wallets: [vaultWalletRow(VAULT_WALLET_ID, VAULT_NAME)],
      accounts: [
        vaultBaseAccountRow(VAULT_WALLET_ID, { accountId: root.accountId, name: VAULT_NAME }),
        ...STAKER_ACCOUNT_IDS.map(shardRow),
      ],
      connections: await disabledConnections([CHAIN_IDS.westendAssetHub]),
      allowedRpcHosts: [WESTEND_ASSET_HUB_HOST],
      openRpcOnFirstLoad: true,
    });
    const stakingPage = await new StakingPage(page, new StakingPageElements()).open();

    await stakingPage.selectAccounts(SHARD_NAMES, LIVE_TIMEOUT.chainData);
    await captureEvidence(page, testInfo, 'Staking page: two staking accounts of the Vault wallet selected');

    await stakingPage.openManageStakeAction(stakingPage.pageElements.changeRewardsDestinationAction);

    const dialog = page.getByRole('dialog');
    // "Restake rewards" builds no transaction for shards (its empty destination fails the
    // address check in staking-payee/model/flow-shards.ts), so the fee never loads; pay out
    // to an outside address instead.
    const payoutAddress = toWestendAddress(FUNDED_ACCOUNT_IDS[2]);
    await dialog.getByText('Transferable rewards', { exact: true }).click();
    await dialog.getByPlaceholder('Payout account address').fill(payoutAddress);
    await page.getByRole('option', { name: payoutAddress }).click();
    await expect(dialog.getByText('Network fee per account')).toBeVisible({ timeout: LIVE_TIMEOUT.confirmation });
    const continueButton = dialog.getByRole('button', { name: ConfirmationModalElements.continueButton, exact: true });
    await expect(continueButton).toBeEnabled({ timeout: LIVE_TIMEOUT.form });
    await continueButton.click();

    await expect(dialog.getByRole('button', { name: ConfirmationModalElements.signButtonName })).toBeVisible({
      timeout: LIVE_TIMEOUT.confirmation,
    });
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
