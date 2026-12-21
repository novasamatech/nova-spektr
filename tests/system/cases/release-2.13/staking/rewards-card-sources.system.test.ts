import { type Page, expect, test } from '@playwright/test';

import { StakingDashboardPageElements } from '../../../pages/_elements/StakingDashboardPageElements';
import { StakingDashboardPage } from '../../../pages/stakingDashboardPage/StakingDashboardPage';
import { describeReleaseCase } from '../../../utils/releaseEvidence';
import { captureEvidence } from '../../../utils/stakingReleaseEvidence';
import {
  type IndexerMock,
  type IndexerName,
  type IndexerScenario,
  GENESIS,
  mockRewardIndexers,
} from '../../../utils/stakingReleaseIndexers';
import { type ReleaseSession, CHAIN_IDS, openReleaseSession } from '../../../utils/stakingReleaseSession';

/**
 * #6077 / #6089 — the Rewards KPI card and its Claim modal say how complete the
 * reward figure is.
 *
 * The card sums the rewards of accounts that hold a staking position, so it
 * needs a real ledger: Polkadot Asset Hub and its relay chain stay connected
 * (every other chain is disabled), the watch-only wallet is a large live
 * nominator, and every reward indexer is served by the mock. Only the reward
 * figures come from the mock; the position comes from the chain.
 */

test.describe.configure({ mode: 'default' });

const TEST_TIMEOUT = 300_000;
const LIVE_DATA_TIMEOUT = 150_000;

// Large active Polkadot Asset Hub nominator — the same stash the staking suite uses.
const NOMINATOR = { name: 'release_rewards_card', address: '13Xo4xYdMRQQoWD7TA9yCDHG1BXqQFvnjeGvU6LHhRhUsBhQ' };

const elements = new StakingDashboardPageElements();

const TEXT = {
  unavailable: "Couldn't load",
  incompleteAssetHub: "Incomplete — rewards on Polkadot Asset Hub couldn't be loaded completely",
  incompletePrefix: 'Incomplete — rewards on',
  claimModalTitle: 'Rewards by validator',
  retry: 'Retry',
  exportCsv: 'Export CSV',
  exportIncompleteAssetHub:
    "Payout history on Polkadot Asset Hub couldn't be fully loaded, so the export would be missing rows.",
};

const ALL_INDEXERS: IndexerName[] = [
  'polkadot',
  'polkadotAssetHub',
  'kusama',
  'kusamaAssetHub',
  'westend',
  'westendAssetHub',
];

const everyIndexer = (behaviour: IndexerScenario[IndexerName]): IndexerScenario =>
  Object.fromEntries(ALL_INDEXERS.map((name) => [name, behaviour]));

test.describe('Release 2.13 — Rewards card completeness (live nominator)', { tag: ['@release-2.13'] }, () => {
  let session: ReleaseSession;
  let indexers: IndexerMock;
  let page: Page;

  test.beforeAll(async ({ browser, baseURL }) => {
    test.setTimeout(240_000);
    session = await openReleaseSession({
      browser,
      baseURL: baseURL ?? '',
      wallet: NOMINATOR,
      enabledChains: { [CHAIN_IDS.polkadot]: 'pass', [CHAIN_IDS.polkadotAssetHub]: 'pass' },
      beforeStart: async (target) => {
        indexers = await mockRewardIndexers(target);
      },
    });
    page = session.page;
  });

  test.afterAll(async () => {
    await session?.close();
  });

  /**
   * A fresh app (no cached answer) on the Staking tab, with the live position
   * loaded.
   */
  const openStakingTab = async (scenario: IndexerScenario): Promise<StakingDashboardPage> => {
    indexers.setScenario(scenario);
    await page.reload();

    const staking = new StakingDashboardPage(page, elements);
    await staking.gotoStakingTab();
    await expect(staking.getPositionRows().first()).toContainText(elements.amountPattern, {
      timeout: LIVE_DATA_TIMEOUT,
    });
    // The Rewards figure shimmers until every staking network has answered.
    await expect(staking.getKpiSkeletons('rewards')).toHaveCount(0, { timeout: LIVE_DATA_TIMEOUT });

    return staking;
  };

  test('R213-C01a: every indexer fails — the Rewards card reads "Couldn\'t load", never $0', async () => {
    const testInfo = test.info();
    test.setTimeout(TEST_TIMEOUT);
    describeReleaseCase(testInfo, {
      id: 'R213-C01a',
      pr: '#6077',
      expected:
        'With every reward indexer failing, the Rewards card of a live nominator shows a grey "Couldn\'t load" in place of the figure — not $0 — and its label says the same.',
    });

    const staking = await openStakingTab(everyIndexer({ fail: true }));
    const card = staking.getKpiCard('rewards');

    await expect(staking.getKpiValue('rewards')).toHaveText(TEXT.unavailable);
    await expect(staking.getKpiValue('rewards')).not.toContainText('$');
    await expect(card).toHaveAttribute('aria-label', new RegExp(`^Rewards, ${TEXT.unavailable}`));
    expect(indexers.requests()).toEqual(
      expect.arrayContaining(['polkadot:RewardsForPeriod@0', 'polkadotAssetHub:RewardsForPeriod@0']),
    );

    await captureEvidence(page, testInfo, 'Every indexer down: Rewards card reads "Couldn\'t load"', card);
    await captureEvidence(page, testInfo, 'Staking tab with every indexer down');
  });

  test('R213-C02: one indexer fails — incomplete total, Claim modal offers Retry and withholds the export', async () => {
    const testInfo = test.info();
    test.setTimeout(TEST_TIMEOUT * 2);
    describeReleaseCase(testInfo, {
      id: 'R213-C02',
      pr: '#6077',
      expected:
        'The Asset Hub indexer fails while the relay indexer answers 5 DOT in full: the card shows the figure with "Incomplete — rewards on Polkadot Asset Hub couldn\'t be loaded completely"; the Claim modal offers Retry and keeps Export CSV disabled with a tooltip; once the indexer answers again, Retry enables the export.',
    });

    const staking = await openStakingTab({
      ...everyIndexer({}),
      polkadot: { periodSum: 5 },
      polkadotAssetHub: { fail: true },
    });
    const card = staking.getKpiCard('rewards');

    await expect(staking.getKpiSubline('rewards')).toHaveText(TEXT.incompleteAssetHub);
    await expect(staking.getKpiValue('rewards')).not.toHaveText(TEXT.unavailable);
    // What the relay indexer holds is still shown: the token amount rides in the label.
    await expect(card).toHaveAttribute('aria-label', /^Rewards, \+5 DOT, Incomplete — rewards on Polkadot Asset Hub/);
    await captureEvidence(
      page,
      testInfo,
      'Rewards card: figure with the incomplete note naming Polkadot Asset Hub',
      card,
    );

    await staking.clickKpiCard('rewards');
    const modal = staking.getModal();
    await expect(modal).toContainText(TEXT.claimModalTitle);

    const retry = modal.getByRole('button', { name: TEXT.retry, exact: true });
    const exportCsv = modal.getByRole('button', { name: TEXT.exportCsv, exact: true });
    await expect(retry).toBeVisible({ timeout: LIVE_DATA_TIMEOUT });
    await expect(exportCsv).toBeDisabled();

    await exportCsv.locator('..').hover();
    const tooltip = page.getByRole('tooltip');
    await expect(tooltip).toHaveText(TEXT.exportIncompleteAssetHub);
    // Let the fade-in finish so the screenshot shows the tooltip as the user reads it.
    await page
      .locator('[data-radix-popper-content-wrapper]')
      .evaluateAll((nodes) =>
        Promise.all(
          nodes.flatMap((node) => node.getAnimations({ subtree: true }).map((animation) => animation.finished)),
        ),
      );
    await captureEvidence(page, testInfo, 'Claim modal: Retry offered, Export CSV disabled with the reason');
    await page.mouse.move(0, 0);

    // The indexer is back: Retry re-reads the incomplete history and the export opens up.
    indexers.setScenario({ ...everyIndexer({}), polkadot: { periodSum: 5 } });
    await retry.click();
    await expect(exportCsv).toBeEnabled({ timeout: LIVE_DATA_TIMEOUT });
    await expect(retry).toBeHidden();
    expect(indexers.requests()).toEqual(expect.arrayContaining(['polkadotAssetHub:MonthlyRewards@0']));
    await captureEvidence(page, testInfo, 'After Retry with the indexer answering: Export CSV enabled', modal);

    await staking.closeOverlay(modal);
  });

  test('R213-C03b: every indexer answers in full with nothing earned — no "Couldn\'t load", no incomplete mark', async () => {
    const testInfo = test.info();
    test.setTimeout(TEST_TIMEOUT);
    describeReleaseCase(testInfo, {
      id: 'R213-C03b',
      pr: '#6077',
      expected:
        'Every indexer answers in full and holds no reward for the window: the Rewards card shows a settled figure ($0) with its window sub-line — neither "Couldn\'t load" nor an incomplete note.',
    });

    const staking = await openStakingTab(everyIndexer({}));
    const card = staking.getKpiCard('rewards');

    await expect(staking.getKpiValue('rewards')).not.toHaveText(TEXT.unavailable);
    await expect(staking.getKpiValue('rewards')).toContainText('$0');
    await expect(staking.getKpiSubline('rewards')).not.toContainText(TEXT.incompletePrefix);
    await expect(staking.getKpiSubline('rewards')).toContainText(/30d$/);

    await captureEvidence(page, testInfo, 'All indexers complete and empty: settled card, no incomplete note', card);
  });

  test('R213-C05d: the card counts agreeing same-chain sums once and adds sums of different chains', async () => {
    const testInfo = test.info();
    test.setTimeout(TEST_TIMEOUT * 2);
    describeReleaseCase(testInfo, {
      id: 'R213-C05d',
      pr: '#6089',
      expected:
        'Both Polkadot indexers say they index Polkadot Asset Hub and report 5 DOT each: the card shows +5 DOT, complete. With their real (different) chains, 5 DOT and 3 DOT are added: +8 DOT. When same-chain sums disagree (5 vs 3), the sum is left out and the card is marked incomplete.',
    });

    let staking = await openStakingTab({
      ...everyIndexer({}),
      polkadot: { genesisHash: GENESIS.polkadotAssetHub, periodSum: 5 },
      polkadotAssetHub: { periodSum: 5 },
    });
    let card = staking.getKpiCard('rewards');
    await expect(card).toHaveAttribute('aria-label', /^Rewards, \+5 DOT, /);
    await expect(staking.getKpiSubline('rewards')).not.toContainText(TEXT.incompletePrefix);
    await captureEvidence(page, testInfo, 'Same chain, same 5 DOT sum: counted once (+5 DOT)', card);

    staking = await openStakingTab({
      ...everyIndexer({}),
      polkadot: { periodSum: 5 },
      polkadotAssetHub: { periodSum: 3 },
    });
    card = staking.getKpiCard('rewards');
    await expect(card).toHaveAttribute('aria-label', /^Rewards, \+8 DOT, /);
    await expect(staking.getKpiSubline('rewards')).not.toContainText(TEXT.incompletePrefix);
    await captureEvidence(page, testInfo, 'Different chains, 5 DOT + 3 DOT: summed (+8 DOT)', card);

    staking = await openStakingTab({
      ...everyIndexer({}),
      polkadot: { genesisHash: GENESIS.polkadotAssetHub, periodSum: 5 },
      polkadotAssetHub: { periodSum: 3 },
    });
    card = staking.getKpiCard('rewards');
    await expect(staking.getKpiSubline('rewards')).toHaveText(TEXT.incompleteAssetHub);
    await expect(card).not.toHaveAttribute('aria-label', /\+[358] DOT/);
    await captureEvidence(page, testInfo, 'Same chain, 5 DOT vs 3 DOT: sum left out, card marked incomplete', card);
  });
});
