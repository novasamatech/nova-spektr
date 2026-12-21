import { type Page } from '@playwright/test';

import { MultiTransferModalWindow } from '../../../pages/modals/MultiTransferModalWindow';
import { expect, test } from '../../../utils/baseRegularFixture';
import { captureEvidence, describeReleaseCase } from '../../../utils/releaseEvidence';

import {
  FUNDED_ACCOUNT_IDS,
  WESTEND_ASSET_HUB_HOST,
  WESTEND_ASSET_HUB_NAME,
  WND,
  connectWestendAssetHub,
  disabledConnectionsExcept,
  indexerPendingOperation,
  routeAccountsIndexer,
  toWestendAddress,
} from './operationsLiveChain';
import {
  SIGN_BUTTON,
  baseAccountRow,
  bootWithSeed,
  multisigAccountRow,
  multisigWallet,
  seedAccount,
  selectWallet,
  vaultWallet,
} from './operationsSeed';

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

const ALERT_TITLE = 'Same transaction already exist';
const OPEN_OPERATIONS = 'Open operations';
const ADD_TO_BASKET = 'Add to basket';

const signatory = FUNDED_ACCOUNT_IDS[0];
const multisigAccountId = FUNDED_ACCOUNT_IDS[1];
const recipients = [FUNDED_ACCOUNT_IDS[2], FUNDED_ACCOUNT_IDS[3]];

const duplicateAmounts = [1n * WND, 2n * WND];
const freshAmounts = [1n * WND, 3n * WND];

const toCsv = (amounts: bigint[]) =>
  `recipient,amount\n${recipients.map((r, i) => `${toWestendAddress(r)},${amounts[i]!.toString()}`).join('\n')}\n`;

const openConfirmation = async (page: Page, modal: MultiTransferModalWindow, fileName: string, csv: string) => {
  await modal.uploadCsv(fileName, csv);
  await expect(modal.continueButton()).toBeEnabled({ timeout: 90_000 });
  await modal.continueButton().click();
  await expect(page.getByRole('dialog').getByRole('button', { name: 'Back', exact: true })).toBeVisible({
    timeout: 60_000,
  });
};

test.describe(
  'Release 2.13 — duplicate multisig operation in confirmations (#6079)',
  { tag: ['@release-2.13'] },
  () => {
    test('bulk transfer confirmation with a pending duplicate shows the alert and hides Sign', async ({
      page,
    }, testInfo) => {
      test.setTimeout(300_000);
      describeReleaseCase(testInfo, {
        id: 'R213-B02',
        pr: '#6079',
        expected:
          'A bulk transfer (multi-transfer) confirmation from a multisig whose call matches an operation still pending on the same chain shows "Same transaction already exist" with "Open operations", and neither Sign nor Add to basket is offered; a different batch confirms normally with Sign.',
      });

      const cosigner = await seedAccount('r213-b02-cosigner');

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

      await bootWithSeed(page, {
        wallets: [vaultWallet(VAULT_WALLET_ID, VAULT_NAME), multisigWallet(MULTISIG_WALLET_ID, MULTISIG_NAME)],
        accounts: [
          baseAccountRow(VAULT_WALLET_ID, { accountId: signatory, name: VAULT_NAME }),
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
        connections: await disabledConnectionsExcept(),
        allowedRpcHosts: [WESTEND_ASSET_HUB_HOST],
      });

      await selectWallet(page, MULTISIG_NAME);

      const modal = new MultiTransferModalWindow(page);
      await modal.openFromSidebar();
      await modal.ensureNetwork(WESTEND_ASSET_HUB_NAME);

      await openConfirmation(page, modal, 'duplicate.csv', toCsv(duplicateAmounts));
      const dialog = page.getByRole('dialog');

      await expect(dialog.getByText(ALERT_TITLE)).toBeVisible({ timeout: 60_000 });
      await captureEvidence(page, testInfo, 'Confirmation of the duplicate batch: alert shown, no Sign');
      await expect(dialog.getByRole('button', { name: OPEN_OPERATIONS })).toBeVisible();
      await expect(dialog.getByRole('button', { name: SIGN_BUTTON })).toHaveCount(0);
      await expect(dialog.getByRole('button', { name: ADD_TO_BASKET })).toHaveCount(0);

      // Control: the same flow with another amount is not a duplicate.
      await dialog.getByRole('button', { name: 'Back', exact: true }).click();
      await openConfirmation(page, modal, 'fresh.csv', toCsv(freshAmounts));
      await expect(dialog.getByRole('button', { name: SIGN_BUTTON })).toBeVisible({ timeout: 60_000 });
      await expect(dialog.getByText(ALERT_TITLE)).toHaveCount(0);
      await captureEvidence(page, testInfo, 'Control: confirmation of a different batch offers Sign, no alert');
    });
  },
);
