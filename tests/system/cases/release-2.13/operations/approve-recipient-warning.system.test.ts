import { type Page } from '@playwright/test';
import { cryptoWaitReady } from '@polkadot/util-crypto';

import { ConfirmationModalElements } from '../../../pages/_elements/ConfirmationModalElements';
import {
  MOCK_ADDRESS_BOOK_URL,
  backendContact,
  markAddressBookEverConnected,
  mockAddressBookBackend,
} from '../../../utils/addressBookBackendMock';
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
  indexerPendingOperation,
  routeAccountsIndexer,
} from '../../../utils/operationsLiveChain';
import { captureEvidence, describeReleaseCase } from '../../../utils/releaseEvidence';
import {
  EFFECTOR_CACHE_KEYS,
  multisigAccountRow,
  multisigWalletRow,
  navigateInApp,
  seedAndBoot,
  vaultBaseAccountRow,
  vaultWalletRow,
} from '../../../utils/seedApp';

/**
 * #6080: the Approve dialog runs the recipient check on the operation's decoded
 * call — every recipient of a batch, and an XCM transfer that names no
 * beneficiary it can read — and signing stays gated on the acknowledgement.
 *
 * Live Westend Asset Hub (the app decodes the call data and prices the approval
 * with its runtime); the pending operations come from the accounts indexer and
 * the paired address book, both answered locally.
 */

const VAULT_WALLET_ID = 7301;
const MULTISIG_WALLET_ID = 7302;
const VAULT_NAME = 'R213 Approver';
const MULTISIG_NAME = 'R213 Approve Multisig';
const CONTACT_NAME = 'R213 Known Payee';

const WARNING_TITLE = 'Recipient is not in your address book';
const APPROVE_BUTTON = 'Approve';
const ACK_LABEL = 'I have verified the recipient address and approve this transfer';

const signatory = FUNDED_ACCOUNT_IDS[0];
const multisigAccountId = FUNDED_ACCOUNT_IDS[1];
const knownRecipient = FUNDED_ACCOUNT_IDS[2];
const secondKnownRecipient = FUNDED_ACCOUNT_IDS[3];

type BuiltCall = { hash: string; data: string };

type Scenario = {
  cosigner: string;
  blockCreated: number;
  calls: { mixedBatch: BuiltCall; knownBatch: BuiltCall; xcmNoBeneficiary: BuiltCall };
};

const operationId = (call: BuiltCall, blockCreated: number) =>
  `${CHAIN_IDS.westendAssetHub}-${call.hash}-${multisigAccountId}-${blockCreated}-1`;

const buildScenario = async (): Promise<Scenario> => {
  await cryptoWaitReady();
  const cosigner = deriveSeedAccount('r213-b04-cosigner');
  const unknownRecipient = deriveSeedAccount('r213-b04-unknown-recipient');

  const api = await connectWestendAssetHub();
  try {
    const transfer = (accountId: string, amount: bigint) =>
      api.tx.balances.transferKeepAlive({ Id: accountId }, amount);
    const toBuilt = (call: { hash: { toHex: () => string }; toHex: () => string }): BuiltCall => ({
      hash: call.hash.toHex(),
      data: call.toHex(),
    });

    const mixedBatch = api.tx.utility.batchAll([
      transfer(knownRecipient, 1n * WND),
      transfer(unknownRecipient.accountId, 2n * WND),
    ]).method;
    const knownBatch = api.tx.utility.batchAll([
      transfer(knownRecipient, 1n * WND),
      transfer(secondKnownRecipient, 2n * WND),
    ]).method;

    // A teleport whose program on the destination is empty: it names no beneficiary.
    const here = { parents: 1, interior: 'Here' };
    const transferAssetsUsingTypeAndThen = api.tx.polkadotXcm?.transferAssetsUsingTypeAndThen;
    if (!transferAssetsUsingTypeAndThen) throw new Error('polkadotXcm.transferAssetsUsingTypeAndThen is absent');
    const xcmNoBeneficiary = transferAssetsUsingTypeAndThen(
      { V4: here },
      { V4: [{ id: here, fun: { Fungible: 1n * WND } }] },
      'Teleport',
      { V4: here },
      'Teleport',
      { V4: [] },
      'Unlimited',
    ).method;

    const blockCreated = (await api.rpc.chain.getHeader()).number.toNumber() - 100;

    return {
      cosigner: cosigner.accountId,
      blockCreated,
      calls: {
        mixedBatch: toBuilt(mixedBatch),
        knownBatch: toBuilt(knownBatch),
        xcmNoBeneficiary: toBuilt(xcmNoBeneficiary),
      },
    };
  } finally {
    await api.disconnect();
  }
};

const seed = async (page: Page, scenario: Scenario) => {
  const { calls, blockCreated, cosigner } = scenario;

  await routeAccountsIndexer(
    page,
    [calls.mixedBatch, calls.knownBatch, calls.xcmNoBeneficiary].map((call, index) =>
      indexerPendingOperation({
        multisigAccountId,
        depositor: cosigner,
        callHash: call.hash,
        callData: call.data,
        blockCreated: blockCreated + index,
      }),
    ),
  );
  // A paired address book makes the recipient check active.
  await markAddressBookEverConnected(page);
  await mockAddressBookBackend(page, {
    baseUrl: MOCK_ADDRESS_BOOK_URL,
    session: {
      accountId: signatory,
      permissions: ['operation-draft:read', 'operation-draft:write', 'address-book:read', 'operation:read'],
    },
    contacts: [
      backendContact('r213-contact-0', CONTACT_NAME, knownRecipient),
      backendContact('r213-contact-1', `${CONTACT_NAME} 2`, secondKnownRecipient),
    ],
  });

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
          { accountId: cosigner, name: 'R213 cosigner' },
        ],
      }),
    ],
    connections: await disabledConnections([CHAIN_IDS.westendAssetHub]),
    effectorCache: { [EFFECTOR_CACHE_KEYS.addressBookBackendUrl]: MOCK_ADDRESS_BOOK_URL },
    allowedRpcHosts: [WESTEND_ASSET_HUB_HOST],
  });

  await navigateInApp(page, '#/operations');
};

/** Opens the Approve dialog of one operation and moves to its confirmation. */
const openApproveConfirmation = async (page: Page, id: string) => {
  const row = page.locator(`[data-operation-id="${id}"]`);
  await expect(row).toBeVisible({ timeout: LIVE_TIMEOUT.chainData });
  await row.getByRole('button', { name: APPROVE_BUTTON, exact: true }).click();

  const dialog = page.getByRole('dialog');
  const continueButton = dialog.getByRole('button', { name: ConfirmationModalElements.continueButton, exact: true });
  await expect(continueButton).toBeEnabled({ timeout: LIVE_TIMEOUT.form });
  await continueButton.click();
  await expect(dialog.getByRole('button', { name: ConfirmationModalElements.signButtonName })).toBeVisible({
    timeout: LIVE_TIMEOUT.confirmation,
  });

  return dialog;
};

const closeDialog = async (page: Page) => {
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
};

test.describe('Release 2.13 — recipient warning on multisig approve (#6080)', { tag: ['@release-2.13'] }, () => {
  test('approving a batch with an unknown recipient warns and keeps Sign disabled until acknowledged', async ({
    page,
  }, testInfo) => {
    test.setTimeout(LIVE_TIMEOUT.case);
    describeReleaseCase(testInfo, {
      id: 'R213-B04',
      pr: '#6080',
      expected:
        'The Approve dialog of a pending multisig batch of transfers with one recipient outside the address book shows "Recipient is not in your address book" and Sign stays disabled until the acknowledgement is ticked; a batch whose recipients are all contacts shows no warning.',
    });

    const scenario = await buildScenario();
    await seed(page, scenario);

    const dialog = await openApproveConfirmation(page, operationId(scenario.calls.mixedBatch, scenario.blockCreated));
    await expect(dialog.getByText(WARNING_TITLE)).toBeVisible();
    await expect(dialog.getByRole('button', { name: ConfirmationModalElements.signButtonName })).toBeDisabled();
    await captureEvidence(page, testInfo, 'Approve: batch with an unknown recipient — warning, Sign disabled');

    await dialog.getByText(ACK_LABEL).click();
    await expect(dialog.getByRole('button', { name: ConfirmationModalElements.signButtonName })).toBeEnabled({
      timeout: LIVE_TIMEOUT.signEnabled,
    });
    await captureEvidence(page, testInfo, 'Approve: acknowledgement ticked — Sign enabled');
    await closeDialog(page);

    const knownDialog = await openApproveConfirmation(
      page,
      operationId(scenario.calls.knownBatch, scenario.blockCreated + 1),
    );
    await expect(knownDialog.getByRole('button', { name: ConfirmationModalElements.signButtonName })).toBeEnabled({
      timeout: LIVE_TIMEOUT.signEnabled,
    });
    await expect(knownDialog.getByText(WARNING_TITLE)).toHaveCount(0);
    await captureEvidence(page, testInfo, 'Control: batch paying only contacts — no warning, Sign enabled');
  });

  test('approving an XCM transfer that names no beneficiary warns like an unknown recipient', async ({
    page,
  }, testInfo) => {
    test.setTimeout(LIVE_TIMEOUT.case);
    describeReleaseCase(testInfo, {
      id: 'R213-B05',
      pr: '#6080',
      expected:
        'The Approve dialog of a pending multisig XCM transfer whose program names no beneficiary (empty custom XCM) shows the unknown-recipient warning and Sign stays disabled until acknowledged.',
    });

    const scenario = await buildScenario();
    await seed(page, scenario);

    const dialog = await openApproveConfirmation(
      page,
      operationId(scenario.calls.xcmNoBeneficiary, scenario.blockCreated + 2),
    );
    await captureEvidence(page, testInfo, 'Approve: XCM transfer without a beneficiary');
    await expect(dialog.getByText(WARNING_TITLE)).toBeVisible();
    await expect(dialog.getByRole('button', { name: ConfirmationModalElements.signButtonName })).toBeDisabled();

    await dialog.getByText(ACK_LABEL).click();
    await expect(dialog.getByRole('button', { name: ConfirmationModalElements.signButtonName })).toBeEnabled({
      timeout: LIVE_TIMEOUT.signEnabled,
    });
    await captureEvidence(page, testInfo, 'Approve XCM: acknowledgement ticked — Sign enabled');
  });
});
