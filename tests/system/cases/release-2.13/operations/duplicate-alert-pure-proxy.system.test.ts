import { type Page } from '@playwright/test';
import { cryptoWaitReady } from '@polkadot/util-crypto';

import { TEST_IDS } from '@/shared/constants';
import { ConfirmationModalElements } from '../../../pages/_elements/ConfirmationModalElements';
import { DashboardPageElements } from '../../../pages/_elements/DashboardPageElements';
import { BaseDashboardPage } from '../../../pages/dashboardPage/BaseDashboardPage';
import { MultiTransferModalWindow } from '../../../pages/modals/MultiTransferModalWindow';
import { expect, test } from '../../../utils/baseRegularFixture';
import { deriveSeedAccount } from '../../../utils/buildMultisigOperations';
import { CHAIN_IDS } from '../../../utils/chainIds';
import { disabledConnections } from '../../../utils/devChains';
import {
  type IndexerOperationNode,
  FUNDED_ACCOUNT_IDS,
  LIVE_TIMEOUT,
  WESTEND_ASSET_HUB_HOST,
  WESTEND_ASSET_HUB_NAME,
  connectWestendAssetHub,
  indexerPendingOperation,
  routeAccountsIndexer,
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

const signatory = FUNDED_ACCOUNT_IDS[0];
const multisigAccountId = FUNDED_ACCOUNT_IDS[4];

/** Selects the multisig and goes through "Create pure proxy" to its
confirmation. */
const openCreatePureProxyConfirmation = async (page: Page) => {
  const dashboard = new BaseDashboardPage(page, new DashboardPageElements());
  await (await dashboard.openWalletManagement()).searchAndSelectWallet(MULTISIG_NAME);
  const walletModal = await dashboard.openWalletManagement();
  await walletModal.openWalletAction(MULTISIG_NAME, walletModal.pageElements.createPureProxyAction);

  await new MultiTransferModalWindow(page).ensureNetwork(WESTEND_ASSET_HUB_NAME);
  const dialog = page.getByRole('dialog');
  const continueButton = dialog.getByRole('button', { name: ConfirmationModalElements.continueButton, exact: true });
  await expect(continueButton).toBeEnabled({ timeout: LIVE_TIMEOUT.form });
  await continueButton.click();
  await expect(dialog.getByRole('button', { name: ConfirmationModalElements.backButton, exact: true })).toBeVisible({
    timeout: LIVE_TIMEOUT.confirmation,
  });

  return dialog;
};

test.describe('Release 2.13 — duplicate alert on create pure proxy (#6079)', { tag: ['@release-2.13'] }, () => {
  test('create pure proxy confirmation with a pending duplicate hides Sign and Add to basket', async ({
    page,
  }, testInfo) => {
    test.setTimeout(LIVE_TIMEOUT.case);
    describeReleaseCase(testInfo, {
      id: 'R213-B03',
      pr: '#6079',
      expected:
        'The "Create pure proxy" confirmation from a multisig whose proxy.createPure(Any, 0, 0) is already pending shows "Same transaction already exist" with "Open operations" and offers neither Sign nor Add to basket; without the pending operation the same confirmation offers Sign.',
    });

    await cryptoWaitReady();
    const cosigner = deriveSeedAccount('r213-b03-cosigner');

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

    const dialog = await openCreatePureProxyConfirmation(page);
    await expect(dialog.getByText(ConfirmationModalElements.duplicateAlertTitle)).toBeVisible({
      timeout: LIVE_TIMEOUT.confirmation,
    });
    await captureEvidence(
      page,
      testInfo,
      'Create pure proxy with a pending duplicate: alert, no Sign, no Add to basket',
    );
    await expect(dialog.getByRole('button', { name: ConfirmationModalElements.openOperationsButton })).toBeVisible();
    await expect(dialog.getByRole('button', { name: ConfirmationModalElements.signButtonName })).toHaveCount(0);
    await expect(dialog.getByRole('button', { name: ConfirmationModalElements.addToBasketButton })).toHaveCount(0);

    // Control: the indexer no longer reports the operation.
    pendingOperations.length = 0;
    await page.reload();
    await page.getByTestId(TEST_IDS.COMMON.WALLET_BUTTON).waitFor();

    const controlDialog = await openCreatePureProxyConfirmation(page);
    await expect(controlDialog.getByRole('button', { name: ConfirmationModalElements.signButtonName })).toBeVisible({
      timeout: LIVE_TIMEOUT.confirmation,
    });
    await expect(controlDialog.getByText(ConfirmationModalElements.duplicateAlertTitle)).toHaveCount(0);
    await captureEvidence(page, testInfo, 'Control without the pending operation: Sign offered, no alert');
  });
});
