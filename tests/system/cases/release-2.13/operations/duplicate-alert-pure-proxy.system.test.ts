import { type Page } from '@playwright/test';

import { TEST_IDS } from '@/shared/constants';
import { MultiTransferModalWindow } from '../../../pages/modals/MultiTransferModalWindow';
import { expect, test } from '../../../utils/baseRegularFixture';
import { captureEvidence, describeReleaseCase } from '../../../utils/releaseEvidence';

import {
  type IndexerOperationNode,
  FUNDED_ACCOUNT_IDS,
  WESTEND_ASSET_HUB_HOST,
  WESTEND_ASSET_HUB_NAME,
  connectWestendAssetHub,
  disabledConnectionsExcept,
  indexerPendingOperation,
  routeAccountsIndexer,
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
 * #6079: "Create pure proxy" from a multisig was one of the confirmations that
 * showed the duplicate alert but still offered Sign and Add to basket. With the
 * same `proxy.createPure(Any, 0, 0)` pending for the multisig, both must be
 * hidden; once the pending operation is gone the same confirmation offers them
 * again (control).
 */

const VAULT_WALLET_ID = 7501;
const MULTISIG_WALLET_ID = 7502;
const VAULT_NAME = 'R213 Pure Proxy Signatory';
const MULTISIG_NAME = 'R213 Pure Proxy Multisig';

const ALERT_TITLE = 'Same transaction already exist';
const OPEN_OPERATIONS = 'Open operations';
const CREATE_PURE_PROXY = 'Create pure proxy';
const ADD_TO_BASKET = 'Add to basket';

const signatory = FUNDED_ACCOUNT_IDS[0];
const multisigAccountId = FUNDED_ACCOUNT_IDS[4];

const openCreatePureProxyConfirmation = async (page: Page) => {
  await page.getByTestId(TEST_IDS.COMMON.WALLET_BUTTON).click();
  await page
    .getByTestId(TEST_IDS.WALLET_MANAGEMENT.WALLET_ITEM)
    .filter({ hasText: MULTISIG_NAME })
    .first()
    // The actions button is a sibling of the wallet item, not inside it.
    .locator('..')
    .getByTestId(TEST_IDS.WALLET_MANAGEMENT.DROPDOWN_ACTIONS)
    .click();
  await page.getByText(CREATE_PURE_PROXY, { exact: true }).click();

  await new MultiTransferModalWindow(page).ensureNetwork(WESTEND_ASSET_HUB_NAME);
  const dialog = page.getByRole('dialog');
  const continueButton = dialog.getByRole('button', { name: 'Continue', exact: true });
  await expect(continueButton).toBeEnabled({ timeout: 90_000 });
  await continueButton.click();
  await expect(dialog.getByRole('button', { name: 'Back', exact: true })).toBeVisible({ timeout: 60_000 });

  return dialog;
};

test.describe('Release 2.13 — duplicate alert on create pure proxy (#6079)', { tag: ['@release-2.13'] }, () => {
  test('create pure proxy confirmation with a pending duplicate hides Sign and Add to basket', async ({
    page,
  }, testInfo) => {
    test.setTimeout(400_000);
    describeReleaseCase(testInfo, {
      id: 'R213-B03',
      pr: '#6079',
      expected:
        'The "Create pure proxy" confirmation from a multisig whose proxy.createPure(Any, 0, 0) is already pending shows "Same transaction already exist" with "Open operations" and offers neither Sign nor Add to basket; without the pending operation the same confirmation offers Sign.',
    });

    const cosigner = await seedAccount('r213-b03-cosigner');

    const api = await connectWestendAssetHub();
    const createPure = api.tx.proxy.createPure('Any', 0, 0).method;
    const blockCreated = (await api.rpc.chain.getHeader()).number.toNumber() - 100;
    await api.disconnect();

    const pendingOperations: IndexerOperationNode[] = [
      indexerPendingOperation({
        multisigAccountId,
        depositor: cosigner.accountId,
        callHash: createPure.hash.toHex(),
        callData: createPure.toHex(),
        blockCreated,
      }),
    ];
    await routeAccountsIndexer(page, pendingOperations);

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

    const dialog = await openCreatePureProxyConfirmation(page);
    await expect(dialog.getByText(ALERT_TITLE)).toBeVisible({ timeout: 60_000 });
    await captureEvidence(
      page,
      testInfo,
      'Create pure proxy with a pending duplicate: alert, no Sign, no Add to basket',
    );
    await expect(dialog.getByRole('button', { name: OPEN_OPERATIONS })).toBeVisible();
    await expect(dialog.getByRole('button', { name: SIGN_BUTTON })).toHaveCount(0);
    await expect(dialog.getByRole('button', { name: ADD_TO_BASKET })).toHaveCount(0);

    // Control: the indexer no longer reports the operation.
    pendingOperations.length = 0;
    await page.reload();
    await page.getByTestId(TEST_IDS.COMMON.WALLET_BUTTON).waitFor();
    await selectWallet(page, MULTISIG_NAME);

    const controlDialog = await openCreatePureProxyConfirmation(page);
    await expect(controlDialog.getByRole('button', { name: SIGN_BUTTON })).toBeVisible({ timeout: 60_000 });
    await expect(controlDialog.getByText(ALERT_TITLE)).toHaveCount(0);
    await captureEvidence(page, testInfo, 'Control without the pending operation: Sign offered, no alert');
  });
});
