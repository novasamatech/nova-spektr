import { ConfirmationModalElements } from '../../../pages/_elements/ConfirmationModalElements';
import { MultiTransferModalWindow } from '../../../pages/modals/MultiTransferModalWindow';
import { expect, test } from '../../../utils/baseRegularFixture';
import { CHAIN_IDS } from '../../../utils/chainIds';
import { disabledConnections } from '../../../utils/devChains';
import {
  FUNDED_ACCOUNT_IDS,
  LIVE_TIMEOUT,
  WESTEND_ASSET_HUB_HOST,
  WESTEND_ASSET_HUB_NAME,
  WND,
  connectWestendAssetHub,
  routeAccountsIndexer,
} from '../../../utils/operationsLiveChain';
import { captureEvidence, describeReleaseCase } from '../../../utils/releaseEvidence';
import { seedAndBoot, vaultBaseAccountRow, vaultWalletRow } from '../../../utils/seedApp';

/**
 * #6088: a batch of transfers too heavy for one extrinsic is refused at signing
 * instead of being split into several separately signed transactions.
 *
 * The multi-transfer form rejects such a file before signing (same static
 * per-extrinsic limit), so the oversized batch reaches the sign step the other
 * way the PR names: as pasted call data ("Build an operation"), signed by a
 * plain Polkadot Vault account on live Westend Asset Hub.
 */

const VAULT_WALLET_ID = 7401;
const VAULT_NAME = 'R213 Heavy Batch Signer';

// A transfer adds ~3.6 KB of proof size on Westend Asset Hub and the normal-class
// extrinsic limit is ~7.3 MB of proof, so 2400 transfers (~8.6 MB) do not fit.
const TRANSFER_COUNT = 2400;

const CUSTOM_OPERATION = 'Custom operation';
const BUILD_OPERATION = 'Build an operation';
const CALL_DATA_PLACEHOLDER = 'Paste the call data here';
const TOO_HEAVY_TITLE = 'Operation is too large to sign';
const VAULT_QR_TITLES = [/Scan with Polkadot Vault/, /Scan the QR code with Polkadot Vault/];

test.describe('Release 2.13 — batch too heavy to sign (#6088)', { tag: ['@release-2.13'] }, () => {
  test('an oversized transfer batch from call data ends on "Operation is too large to sign" with nothing to sign', async ({
    page,
  }, testInfo) => {
    test.setTimeout(LIVE_TIMEOUT.case);
    describeReleaseCase(testInfo, {
      id: 'R213-B06',
      pr: '#6088',
      expected:
        'A utility.batchAll of transfers too heavy for one extrinsic, pasted as call data and signed by a plain Polkadot Vault account, ends on the "Operation is too large to sign" screen; no Polkadot Vault QR / signing request is shown.',
    });

    const signer = FUNDED_ACCOUNT_IDS[0];
    const recipient = FUNDED_ACCOUNT_IDS[2];

    const api = await connectWestendAssetHub();
    const callData = api.tx.utility
      .batchAll(Array.from({ length: TRANSFER_COUNT }, () => api.tx.balances.transferKeepAlive({ Id: recipient }, WND)))
      .method.toHex();
    await api.disconnect();

    await routeAccountsIndexer(page, []);
    await seedAndBoot(page, {
      wallets: [vaultWalletRow(VAULT_WALLET_ID, VAULT_NAME)],
      accounts: [vaultBaseAccountRow(VAULT_WALLET_ID, { accountId: signer, name: VAULT_NAME })],
      connections: await disabledConnections([CHAIN_IDS.westendAssetHub]),
      allowedRpcHosts: [WESTEND_ASSET_HUB_HOST],
    });

    await page.getByRole('button', { name: CUSTOM_OPERATION }).click();
    await page.getByText(BUILD_OPERATION, { exact: true }).click();

    const dialog = page.getByRole('dialog');
    await new MultiTransferModalWindow(page).ensureNetwork(WESTEND_ASSET_HUB_NAME);
    await dialog.getByPlaceholder(CALL_DATA_PLACEHOLDER).fill(callData);

    const continueButton = dialog.getByRole('button', { name: ConfirmationModalElements.continueButton, exact: true });
    await expect(continueButton).toBeEnabled({ timeout: LIVE_TIMEOUT.chainData });
    await captureEvidence(page, testInfo, `Call data of a ${TRANSFER_COUNT}-transfer batch pasted`);
    await continueButton.click();

    const signButton = dialog.getByRole('button', { name: ConfirmationModalElements.signButtonName });
    await expect(signButton).toBeEnabled({ timeout: LIVE_TIMEOUT.chainData });
    await captureEvidence(page, testInfo, 'Confirmation of the oversized batch');
    await signButton.click();

    await expect(page.getByText(TOO_HEAVY_TITLE)).toBeVisible({ timeout: LIVE_TIMEOUT.chainData });
    for (const qrTitle of VAULT_QR_TITLES) {
      await expect(page.getByText(qrTitle)).toHaveCount(0);
    }
    await captureEvidence(page, testInfo, 'Sign step: "Operation is too large to sign", no Polkadot Vault QR');
  });
});
