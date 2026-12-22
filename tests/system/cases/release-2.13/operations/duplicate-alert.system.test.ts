import { type Page } from '@playwright/test';
import { cryptoWaitReady } from '@polkadot/util-crypto';

import { ConfirmationModalElements } from '../../../pages/_elements/ConfirmationModalElements';
import { DashboardPageElements } from '../../../pages/_elements/DashboardPageElements';
import { BaseDashboardPage } from '../../../pages/dashboardPage/BaseDashboardPage';
import { MultiTransferModalWindow } from '../../../pages/modals/MultiTransferModalWindow';
import { expect, test } from '../../../utils/baseRegularFixture';
import { deriveSeedAccount } from '../../../utils/buildMultisigOperations';
import { CHAIN_IDS } from '../../../utils/chainIds';
import { disabledConnections } from '../../../utils/devChains';
import {
  FUNDED_ACCOUNT_IDS,
  LIVE_TIMEOUT,
  WESTEND_ASSET_HUB_HOST,
  WESTEND_ASSET_HUB_NAME,
  WND,
  connectWestendAssetHub,
  indexerPendingOperation,
  routeAccountsIndexer,
  toWestendAddress,
} from '../../../utils/operationsLiveChain';
import { captureEvidence, describeReleaseCase } from '../../../utils/releaseEvidence';
import {
  multisigAccountRow,
  multisigWalletRow,
  seedAndBoot,
  vaultBaseAccountRow,
  vaultWalletRow,
} from '../../../utils/seedApp';

/**
 * #6079: a multisig confirmation whose call matches an operation still pending
 * on the same chain shows the "Same transaction already exist" alert with "Open
 * operations", and offers neither Sign nor Add to basket.
 *
 * Live Westend Asset Hub (fee, deposit and the call hash need its runtime); the
 * pending operation reaches the app through the accounts indexer, answered
 * locally with the call the form will build.
 */

const VAULT_WALLET_ID = 7201;
const MULTISIG_WALLET_ID = 7202;
const VAULT_NAME = 'R213 Duplicate Signatory';
const MULTISIG_NAME = 'R213 Duplicate Multisig';

const signatory = FUNDED_ACCOUNT_IDS[0];
const multisigAccountId = FUNDED_ACCOUNT_IDS[1];
const recipients = [FUNDED_ACCOUNT_IDS[2], FUNDED_ACCOUNT_IDS[3]];

const duplicateAmounts = [1n * WND, 2n * WND];
const freshAmounts = [1n * WND, 3n * WND];

const toCsv = (amounts: bigint[]) =>
  `recipient,amount\n${recipients.map((r, i) => `${toWestendAddress(r)},${amounts[i]!.toString()}`).join('\n')}\n`;

const openConfirmation = async (page: Page, modal: MultiTransferModalWindow, fileName: string, csv: string) => {
  await modal.uploadCsv(fileName, csv);
  await expect(modal.continueButton()).toBeEnabled({ timeout: LIVE_TIMEOUT.form });
  await modal.continueButton().click();
  await expect(
    page.getByRole('dialog').getByRole('button', { name: ConfirmationModalElements.backButton, exact: true }),
  ).toBeVisible({ timeout: LIVE_TIMEOUT.confirmation });
};

test.describe(
  'Release 2.13 — duplicate multisig operation in confirmations (#6079)',
  { tag: ['@release-2.13'] },
  () => {
    test('bulk transfer confirmation with a pending duplicate shows the alert and hides Sign', async ({
      page,
    }, testInfo) => {
      test.setTimeout(LIVE_TIMEOUT.case);
      describeReleaseCase(testInfo, {
        id: 'R213-B02',
        pr: '#6079',
        expected:
          'A bulk transfer (multi-transfer) confirmation from a multisig whose call matches an operation still pending on the same chain shows "Same transaction already exist" with "Open operations", and neither Sign nor Add to basket is offered; a different batch confirms normally with Sign.',
      });

      await cryptoWaitReady();
      const cosigner = deriveSeedAccount('r213-b02-cosigner');

      const api = await connectWestendAssetHub();
      const duplicateCall = api.tx.utility.batchAll(
        recipients.map((r, i) => api.tx.balances.transferKeepAlive({ Id: r }, duplicateAmounts[i]!)),
      ).method;
      const currentBlock = (await api.rpc.chain.getHeader()).number.toNumber();
      await api.disconnect();

      await routeAccountsIndexer(page, [
        indexerPendingOperation({
          multisigAccountId,
          depositor: cosigner.accountId,
          callHash: duplicateCall.hash.toHex(),
          callData: duplicateCall.toHex(),
          blockCreated: currentBlock - 100,
        }),
      ]);

      await seedAndBoot(page, {
        wallets: [vaultWalletRow(VAULT_WALLET_ID, VAULT_NAME), multisigWalletRow(MULTISIG_WALLET_ID, MULTISIG_NAME)],
        accounts: [
          vaultBaseAccountRow(VAULT_WALLET_ID, { accountId: signatory, name: VAULT_NAME }),
          multisigAccountRow(MULTISIG_WALLET_ID, {
            accountId: multisigAccountId,
            name: MULTISIG_NAME,
            threshold: 2,
            signatories: [
              { accountId: signatory, name: VAULT_NAME },
              { accountId: cosigner.accountId, name: 'R213 cosigner' },
            ],
          }),
        ],
        connections: await disabledConnections([CHAIN_IDS.westendAssetHub]),
        allowedRpcHosts: [WESTEND_ASSET_HUB_HOST],
      });

      const walletModal = await new BaseDashboardPage(page, new DashboardPageElements()).openWalletManagement();
      await walletModal.searchAndSelectWallet(MULTISIG_NAME);

      const modal = new MultiTransferModalWindow(page);
      await modal.openFromSidebar();
      await modal.ensureNetwork(WESTEND_ASSET_HUB_NAME);

      await openConfirmation(page, modal, 'duplicate.csv', toCsv(duplicateAmounts));
      const dialog = page.getByRole('dialog');

      await expect(dialog.getByText(ConfirmationModalElements.duplicateAlertTitle)).toBeVisible({
        timeout: LIVE_TIMEOUT.confirmation,
      });
      await captureEvidence(page, testInfo, 'Confirmation of the duplicate batch: alert shown, no Sign');
      await expect(dialog.getByRole('button', { name: ConfirmationModalElements.openOperationsButton })).toBeVisible();
      await expect(dialog.getByRole('button', { name: ConfirmationModalElements.signButtonName })).toHaveCount(0);
      await expect(dialog.getByRole('button', { name: ConfirmationModalElements.addToBasketButton })).toHaveCount(0);

      // Control: the same flow with another amount is not a duplicate.
      await dialog.getByRole('button', { name: ConfirmationModalElements.backButton, exact: true }).click();
      await openConfirmation(page, modal, 'fresh.csv', toCsv(freshAmounts));
      await expect(dialog.getByRole('button', { name: ConfirmationModalElements.signButtonName })).toBeVisible({
        timeout: LIVE_TIMEOUT.confirmation,
      });
      await expect(dialog.getByText(ConfirmationModalElements.duplicateAlertTitle)).toHaveCount(0);
      await captureEvidence(page, testInfo, 'Control: confirmation of a different batch offers Sign, no alert');
    });
  },
);
