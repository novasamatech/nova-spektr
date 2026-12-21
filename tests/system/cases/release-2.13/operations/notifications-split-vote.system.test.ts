import { cryptoWaitReady } from '@polkadot/util-crypto';

import { formatBalance } from '@/shared/lib/utils/balance';
import { NotificationsPageElements } from '../../../pages/_elements/NotificationsPageElements';
import { NotificationsPage } from '../../../pages/notificationsPage/NotificationsPage';
import { expect, test } from '../../../utils/baseRegularFixture';
import { type SeedAccount, deriveMultisigAccountId, deriveSeedAccount } from '../../../utils/buildMultisigOperations';
import { CHAIN_IDS } from '../../../utils/chainIds';
import { pendingOperation } from '../../../utils/operationsSeed';
import { captureEvidence, describeReleaseCase } from '../../../utils/releaseEvidence';
import {
  type SeedState,
  EFFECTOR_CACHE_KEYS,
  multisigAccountRow,
  multisigWalletRow,
  navigateInApp,
  seedAndBoot,
  vaultBaseAccountRow,
  vaultWalletRow,
} from '../../../utils/seedApp';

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
const DOT_PRECISION = 10;
// A split vote counts at 0.1× its balance on chain (`Conviction::None`).
const SPLIT_VOTE_DIVISOR = 10n;

/** The votes a split-vote balance gives, formatted as the app shows a balance. */
const toSplitVotes = (balance: string): string => {
  const { formatted, suffix } = formatBalance(
    (BigInt(balance.replaceAll(',', '')) / SPLIT_VOTE_DIVISOR).toString(),
    DOT_PRECISION,
  );

  return `${formatted}${suffix}`;
};

const TRANSFER_VALUE = '1250000000000'; // 125 DOT

const SPLIT_VOTE_HASH = `0x${'5a'.repeat(32)}`;
const TRANSFER_HASH = `0x${'7b'.repeat(32)}`;
const BROKEN_HASH = `0x${'9c'.repeat(32)}`;
const BLOCK = 4_000_000;
const TIMESTAMP_MS = 1_702_000_000_000;

const RENDER_TIMEOUT_MS = 30_000;
const FALLBACK_SCREEN_TEXT = 'Sorry, something went wrong';
const OPERATION_UNAVAILABLE = "This operation can't be displayed";
// Labels of the expanded vote details (`operation.details.votes`, `governance.referendum.*`).
const VOTE_TEXT = { label: 'Number of votes', split: 'Split', aye: 'Aye', nay: 'Nay' } as const;
const KNOWN_DEFECT = 'fixed in #6103 (not merged into rc/2.13.0 yet)';

type Scenario = {
  signatories: SeedAccount[];
  multisigAccountId: string;
  splitVoteOperationId: string;
};

const buildScenario = async (): Promise<{ scenario: Scenario; state: SeedState }> => {
  await cryptoWaitReady();
  const signatories = ['r213-b01-a', 'r213-b01-b', 'r213-b01-c'].map(deriveSeedAccount);
  const recipient = deriveSeedAccount('r213-b01-recipient');
  const multisigAccountId = deriveMultisigAccountId(
    signatories.map((s) => s.accountId),
    2,
  );
  const depositor = signatories[0]!.accountId;

  const splitVote = pendingOperation({
    chainId: CHAIN_IDS.polkadotAssetHub,
    multisigAccountId,
    depositor,
    callHash: SPLIT_VOTE_HASH,
    callData: null,
    transaction: {
      chainId: CHAIN_IDS.polkadotAssetHub,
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
    chainId: CHAIN_IDS.polkadotAssetHub,
    multisigAccountId,
    depositor,
    callHash: TRANSFER_HASH,
    callData: null,
    transaction: {
      chainId: CHAIN_IDS.polkadotAssetHub,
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
    chainId: CHAIN_IDS.polkadotAssetHub,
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
        vaultWalletRow(VAULT_WALLET_ID, 'R213 Split Vote Signatories'),
        multisigWalletRow(MULTISIG_WALLET_ID, MULTISIG_NAME),
      ],
      accounts: [
        ...signatories.map((s) => vaultBaseAccountRow(VAULT_WALLET_ID, { accountId: s.accountId, name: s.seed })),
        multisigAccountRow(MULTISIG_WALLET_ID, {
          accountId: multisigAccountId,
          name: MULTISIG_NAME,
          threshold: 2,
          signatories: signatories.map((s) => ({ accountId: s.accountId, name: s.seed })),
        }),
      ],
      effectorCache: { [EFFECTOR_CACHE_KEYS.multisigOperations]: [splitVote, transfer] },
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
      defect: KNOWN_DEFECT,
    });

    const { state } = await buildScenario();
    await seedAndBoot(page, state);
    const notificationsPage = await new NotificationsPage(page, new NotificationsPageElements()).open();

    const rows = notificationsPage.rows();
    const voteRow = rows.filter({ hasText: /^Vote/ }).filter({ hasText: 'created' });
    const transferRow = rows.filter({ hasText: 'Transfer' }).filter({ hasText: 'created' });
    const brokenRow = notificationsPage.undrawableRows();

    await expect(voteRow).toHaveCount(1);
    await expect(voteRow.getByText(MULTISIG_NAME)).toBeVisible();
    await expect(notificationsPage.viewOperationButton(voteRow)).toBeVisible();
    await expect(transferRow).toHaveCount(1);
    await expect(rows).toHaveCount(3);
    await expect(page.getByText(FALLBACK_SCREEN_TEXT)).toHaveCount(0);

    await captureEvidence(page, testInfo, 'Notifications: split-vote and transfer rows render next to the broken one');
    await captureEvidence(page, testInfo, 'Split-vote notification row', voteRow);
    await captureEvidence(page, testInfo, 'Row of the notification that cannot be drawn', brokenRow);

    await expect(brokenRow).toHaveText(new RegExp(notificationsPage.pageElements.rowUnavailableText));
  });

  test('a pending split-vote operation renders and expands on the Operations page', async ({ page }, testInfo) => {
    describeReleaseCase(testInfo, {
      id: 'R213-B09',
      pr: '#6078',
      expected:
        'A pending multisig operation whose call is a Split conviction vote renders as a normal row (not "This operation can\'t be displayed") and expands to its vote details: split vote shown per direction: decision Split, Aye and Nay votes at 0.1× (Conviction::None).',
      defect: KNOWN_DEFECT,
    });

    const { scenario, state } = await buildScenario();
    await seedAndBoot(page, state);
    await navigateInApp(page, '#/operations');

    // A row that fails to render is replaced by the placeholder, without its operation id:
    // wait for whichever of the two the split-vote operation ends up as.
    const row = page.locator(`[data-operation-id="${scenario.splitVoteOperationId}"]`);
    const placeholder = page.getByText(OPERATION_UNAVAILABLE);
    await expect(page.getByText('Transfer', { exact: true })).toBeVisible({ timeout: RENDER_TIMEOUT_MS });
    await expect(row.or(placeholder).first()).toBeVisible({ timeout: RENDER_TIMEOUT_MS });
    await captureEvidence(page, testInfo, 'Operations page with the pending split-vote and transfer operations');

    await expect(placeholder).toHaveCount(0);
    await expect(row).toBeVisible();
    await captureEvidence(page, testInfo, 'Split-vote operation row', row);

    await row.locator('button').first().press('Enter');
    await expect(row.getByText(VOTE_TEXT.label, { exact: true })).toBeVisible();
    await expect(row.getByText(VOTE_TEXT.split, { exact: true })).toBeVisible();
    await expect(row.getByText(`${VOTE_TEXT.aye}: ${toSplitVotes(SPLIT_AYE)} votes`, { exact: true })).toBeVisible();
    await expect(row.getByText(`${VOTE_TEXT.nay}: ${toSplitVotes(SPLIT_NAY)} votes`, { exact: true })).toBeVisible();
    await captureEvidence(page, testInfo, 'Split-vote operation expanded', row);
  });
});
