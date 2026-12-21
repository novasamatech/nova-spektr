import { expect, test } from '../../../utils/baseRegularFixture';
import { captureEvidence, describeReleaseCase } from '../../../utils/releaseEvidence';

import {
  type SeedAccount,
  POLKADOT_ASSET_HUB_ID,
  baseAccountRow,
  bootWithSeed,
  deriveMultisigAccountId,
  multisigAccountRow,
  multisigWallet,
  navigateInApp,
  pendingOperation,
  seedAccount,
  vaultWallet,
} from './operationsSeed';

/**
 * #6078: the amount of a `convictionVoting.vote` call is read per vote shape,
 * and a notification that cannot be drawn is isolated to its own row.
 *
 * Hermetic: every RPC websocket is closed, so the app serves the seeded
 * operations cache verbatim. The vote is stored in the shape the call-data
 * decoder produces (`vote: decoded.args[1].toHuman()`), i.e. with thousands
 * separators.
 */

const VAULT_WALLET_ID = 7101;
const MULTISIG_WALLET_ID = 7102;
const MULTISIG_NAME = 'R213 Split Vote Multisig';

const SPLIT_AYE = '1,000,000,000,000'; // 100 DOT
const SPLIT_NAY = '500,000,000,000'; // 50 DOT
const TRANSFER_VALUE = '1250000000000'; // 125 DOT

const SPLIT_VOTE_HASH = `0x${'5a'.repeat(32)}`;
const TRANSFER_HASH = `0x${'7b'.repeat(32)}`;
const BROKEN_HASH = `0x${'9c'.repeat(32)}`;
const BLOCK = 4_000_000;
const TIMESTAMP_MS = 1_702_000_000_000;

const FALLBACK_SCREEN_TEXT = 'Sorry, something went wrong';
const NOTIFICATION_UNAVAILABLE = "This notification can't be displayed";
const OPERATION_UNAVAILABLE = "This operation can't be displayed";

type Scenario = {
  signatories: SeedAccount[];
  multisigAccountId: string;
  splitVoteOperationId: string;
};

const buildScenario = async () => {
  const signatories = await Promise.all(['r213-b01-a', 'r213-b01-b', 'r213-b01-c'].map(seedAccount));
  const recipient = await seedAccount('r213-b01-recipient');
  const multisigAccountId = deriveMultisigAccountId(
    signatories.map((s) => s.accountId),
    2,
  );
  const depositor = signatories[0]!.accountId;

  const splitVote = pendingOperation({
    chainId: POLKADOT_ASSET_HUB_ID,
    multisigAccountId,
    depositor,
    callHash: SPLIT_VOTE_HASH,
    callData: null,
    transaction: {
      chainId: POLKADOT_ASSET_HUB_ID,
      accountId: multisigAccountId,
      type: 'vote',
      section: 'convictionVoting',
      method: 'vote',
      args: { referendum: '1500', vote: { Split: { aye: SPLIT_AYE, nay: SPLIT_NAY } } },
    },
    blockCreated: BLOCK,
    indexCreated: 1,
    timestamp: TIMESTAMP_MS,
  });

  const transfer = pendingOperation({
    chainId: POLKADOT_ASSET_HUB_ID,
    multisigAccountId,
    depositor,
    callHash: TRANSFER_HASH,
    callData: null,
    transaction: {
      chainId: POLKADOT_ASSET_HUB_ID,
      accountId: multisigAccountId,
      type: 'transfer',
      section: 'balances',
      method: 'transferKeepAlive',
      args: { assetId: '0', dest: { Id: recipient.accountId }, value: TRANSFER_VALUE },
    },
    blockCreated: BLOCK,
    indexCreated: 2,
    timestamp: TIMESTAMP_MS + 1000,
  });

  const now = Date.now();
  const operationNotification = (id: number, callHash: string, index: number, minutesAgo: number) => ({
    id,
    key: `r213-b01-${id}`,
    read: false,
    dateCreated: now - minutesAgo * 60_000,
    type: 'MultisigOperationNotification',
    status: 'info',
    issuer: multisigAccountId,
    chainId: POLKADOT_ASSET_HUB_ID,
    title: 'Operation created',
    multisigAccountId,
    callHash,
    callTimepoint: { height: BLOCK, index },
  });

  // A stored notification of an unexpected shape: no call timepoint, so its row
  // throws while it renders.
  const { callTimepoint: _omitted, ...brokenNotification } = operationNotification(9003, BROKEN_HASH, 3, 3);

  const scenario: Scenario = { signatories, multisigAccountId, splitVoteOperationId: splitVote.id };

  return {
    scenario,
    state: {
      wallets: [
        vaultWallet(VAULT_WALLET_ID, 'R213 Split Vote Signatories'),
        multisigWallet(MULTISIG_WALLET_ID, MULTISIG_NAME),
      ],
      accounts: [
        ...signatories.map((s) => baseAccountRow(VAULT_WALLET_ID, { accountId: s.accountId, name: s.seed })),
        multisigAccountRow(MULTISIG_WALLET_ID, {
          accountId: multisigAccountId,
          name: MULTISIG_NAME,
          threshold: 2,
          signatories: signatories.map((s) => ({ accountId: s.accountId, name: s.seed })),
        }),
      ],
      operations: [splitVote, transfer],
      notifications: [
        operationNotification(9001, SPLIT_VOTE_HASH, 1, 1),
        operationNotification(9002, TRANSFER_HASH, 2, 2),
        brokenNotification,
      ],
    },
  };
};

test.describe('Release 2.13 — split votes and notification rows (#6078)', { tag: ['@release-2.13'] }, () => {
  test('a split-vote notification renders, and an undrawable notification is isolated to its row', async ({
    page,
  }, testInfo) => {
    describeReleaseCase(testInfo, {
      id: 'R213-B01',
      pr: '#6078',
      expected:
        'The Notifications page renders a multisig notification for a Split conviction vote; a notification that cannot be drawn reads "This notification can\'t be displayed" while the other rows keep rendering and no app-wide error screen appears.',
    });

    const { state } = await buildScenario();
    await bootWithSeed(page, state);
    await navigateInApp(page, '#/notifications');

    const rows = page.locator('li');
    const voteRow = rows.filter({ hasText: /^Vote/ }).filter({ hasText: 'created' });
    const transferRow = rows.filter({ hasText: 'Transfer' }).filter({ hasText: 'created' });
    // The seeded broken notification is the oldest of the three, so it is the last row of the day.
    const brokenRow = rows.nth(2);

    await expect(voteRow).toHaveCount(1);
    await expect(voteRow.getByText(MULTISIG_NAME)).toBeVisible();
    await expect(voteRow.getByRole('button', { name: 'View Operation' })).toBeVisible();
    await expect(transferRow).toHaveCount(1);
    await expect(rows).toHaveCount(3);
    await expect(page.getByText(FALLBACK_SCREEN_TEXT)).toHaveCount(0);

    await captureEvidence(page, testInfo, 'Notifications: split-vote and transfer rows render next to the broken one');
    await captureEvidence(page, testInfo, 'Split-vote notification row', voteRow);
    await captureEvidence(page, testInfo, 'Row of the notification that cannot be drawn', brokenRow);

    await expect(brokenRow).toHaveText(new RegExp(NOTIFICATION_UNAVAILABLE));
  });

  test('a pending split-vote operation renders and expands on the Operations page', async ({ page }, testInfo) => {
    describeReleaseCase(testInfo, {
      id: 'R213-B09',
      pr: '#6078',
      expected:
        'A pending multisig operation whose call is a Split conviction vote renders as a normal row (not "This operation can\'t be displayed") and expands to its vote details: the vote is read per shape, not as SplitAbstain.',
    });

    const { scenario, state } = await buildScenario();
    await bootWithSeed(page, state);
    await navigateInApp(page, '#/operations');

    // A row that fails to render is replaced by the placeholder, without its operation id:
    // wait for whichever of the two the split-vote operation ends up as.
    const row = page.locator(`[data-operation-id="${scenario.splitVoteOperationId}"]`);
    const placeholder = page.getByText(OPERATION_UNAVAILABLE);
    await expect(page.getByText('Transfer', { exact: true })).toBeVisible({ timeout: 30_000 });
    await expect(row.or(placeholder).first()).toBeVisible({ timeout: 30_000 });
    await captureEvidence(page, testInfo, 'Operations page with the pending split-vote and transfer operations');

    await expect(placeholder).toHaveCount(0);
    await expect(row).toBeVisible();
    await captureEvidence(page, testInfo, 'Split-vote operation row', row);

    await row.locator('button').first().press('Enter');
    await expect(row.getByText('Votes', { exact: true })).toBeVisible();
    await captureEvidence(page, testInfo, 'Split-vote operation expanded', row);
  });
});
