import { type Locator, type Page, expect, test } from '@playwright/test';

import { StakingDashboardPageElements } from '../../../pages/_elements/StakingDashboardPageElements';
import { StakingDashboardPage } from '../../../pages/stakingDashboardPage/StakingDashboardPage';
import { describeReleaseCase } from '../../../utils/releaseEvidence';
import { captureEvidence } from '../../../utils/stakingReleaseEvidence';
import {
  type IndexerMock,
  type IndexerScenario,
  type MockPayout,
  GENESIS,
  mockRewardIndexers,
} from '../../../utils/stakingReleaseIndexers';
import { type ReleaseSession, openReleaseSession } from '../../../utils/stakingReleaseSession';

/**
 * #6077 / #6089 — the rewards chart of the Staking tab is built only from
 * reward indexers that were read in full, and says so when one was not.
 *
 * Hermetic: no chain is enabled and every reward indexer is served by the mock,
 * so the chart (which asks for the selected accounts, not for staking
 * positions) is fed only by the rows each case chooses. Polkadot Asset Hub's
 * history comes from two indexers — the relay chain's (`polkadot`) and the
 * hub's own (`polkadotAssetHub`).
 */

test.describe.configure({ mode: 'default' });

const TEST_TIMEOUT = 180_000;
const DATA_TIMEOUT = 60_000;

const WALLET = { name: 'release_rewards_chart', address: '13Xo4xYdMRQQoWD7TA9yCDHG1BXqQFvnjeGvU6LHhRhUsBhQ' };

const elements = new StakingDashboardPageElements();

const TEXT = {
  unavailableTotal: "Couldn't load",
  unavailableTitle: "Couldn't load reward history",
  incompleteNote: "incomplete — some history couldn't be loaded",
  incompleteTitle: 'Reward history is incomplete',
  emptyTitle: 'No rewards yet',
};

const payout = (id: string, amount: number, daysAgo: number, blockNumber: number): MockPayout => ({
  id,
  amount,
  daysAgo,
  blockNumber,
});

/**
 * The chart card. Dashboard widgets sit in a dnd-kit wrapper with
 * `role="button"`, named after everything the card reads — the chart's starts
 * with its title and its two switches.
 */
const getChart = (staking: StakingDashboardPage): Locator =>
  staking
    .getPanel()
    .getByRole('button', { name: /^Rewards Rewards asset Rewards period/ })
    .last();

/** The headline total — the card's only heading. */
const getTotal = (chart: Locator): Locator => chart.getByRole('heading', { level: 4 }).first();

test.describe('Release 2.13 — rewards chart reads only complete indexers', { tag: ['@release-2.13'] }, () => {
  let session: ReleaseSession;
  let indexers: IndexerMock;
  let page: Page;

  test.beforeAll(async ({ browser, baseURL }) => {
    test.setTimeout(180_000);
    session = await openReleaseSession({
      browser,
      baseURL: baseURL ?? '',
      wallet: WALLET,
      enabledChains: {},
      beforeStart: async (target) => {
        indexers = await mockRewardIndexers(target);
      },
    });
    page = session.page;
  });

  test.afterAll(async () => {
    await session?.close();
  });

  /** A fresh app (no cached answer) on the Staking tab, chart switched to DOT. */
  const openChart = async (scenario: IndexerScenario): Promise<{ chart: Locator; staking: StakingDashboardPage }> => {
    indexers.setScenario(scenario);
    await page.reload();

    const staking = new StakingDashboardPage(page, elements);
    await staking.gotoStakingTab();
    await staking
      .getRewardsAssetSwitch()
      .getByRole('button', { name: 'DOT', exact: true })
      .click({ force: true, timeout: DATA_TIMEOUT });

    const chart = getChart(staking);
    await expect(chart).toBeVisible();
    // The total shimmers until the history has answered.
    await expect(getTotal(chart)).toBeVisible({ timeout: DATA_TIMEOUT });

    return { chart, staking };
  };

  test('R213-C01b: every indexer fails — the chart reads "Couldn\'t load", never 0 or "No rewards yet"', async () => {
    const testInfo = test.info();
    test.setTimeout(TEST_TIMEOUT);
    describeReleaseCase(testInfo, {
      id: 'R213-C01b',
      pr: '#6077',
      expected:
        'With both Polkadot reward indexers failing, the rewards chart shows "Couldn\'t load" as its total and "Couldn\'t load reward history" in the plot — no 0 DOT and no "No rewards yet".',
    });

    const { chart } = await openChart({ polkadot: { fail: true }, polkadotAssetHub: { fail: true } });

    await expect(getTotal(chart)).toHaveText(TEXT.unavailableTotal);
    await expect(chart).toContainText(TEXT.unavailableTitle);
    await expect(chart).not.toContainText(TEXT.emptyTitle);
    await expect(getTotal(chart)).not.toContainText('DOT');
    expect(indexers.requests().filter((r) => r.includes(':MonthlyRewards'))).toEqual(
      expect.arrayContaining(['polkadot:MonthlyRewards@0', 'polkadotAssetHub:MonthlyRewards@0']),
    );

    await captureEvidence(page, testInfo, 'Chart with both indexers down: "Couldn\'t load" total and plot', chart);
  });

  test('R213-C03: every indexer answers in full with no rows — "No rewards yet"', async () => {
    const testInfo = test.info();
    test.setTimeout(TEST_TIMEOUT);
    describeReleaseCase(testInfo, {
      id: 'R213-C03',
      pr: '#6077',
      expected:
        'When every indexer answers in full and holds no payout, the chart says "No rewards yet" with a 0 DOT total and no incomplete mark.',
    });

    const { chart } = await openChart({ polkadot: { payouts: [] }, polkadotAssetHub: { payouts: [] } });

    await expect(chart).toContainText(TEXT.emptyTitle);
    await expect(getTotal(chart)).toHaveText('0 DOT');
    await expect(chart).not.toContainText(TEXT.incompleteNote);
    await expect(chart).not.toContainText(TEXT.unavailableTotal);

    await captureEvidence(page, testInfo, 'Chart with both indexers complete and empty: "No rewards yet"', chart);
  });

  test('R213-C04a: an indexer that fails mid-walk contributes none of its rows', async () => {
    const testInfo = test.info();
    test.setTimeout(TEST_TIMEOUT * 2);
    describeReleaseCase(testInfo, {
      id: 'R213-C04a',
      pr: '#6089',
      expected:
        'Control: the hub indexer read in full over two pages (150 × 1 DOT) adds to the relay indexer (2 DOT) — 152 DOT. When its second page fails, none of its first 100 rows are counted: total 2 DOT, marked incomplete.',
    });

    const relay = { payouts: [payout('relay-1', 2, 3, 900)] };

    // Control: the same 150 rows, read in full, are counted.
    const full = await openChart({
      polkadot: relay,
      polkadotAssetHub: {
        payouts: Array.from({ length: 150 }, (_, i) => payout(`hub-${i}`, 1, 1 + (i % 5), 5000 + i)),
      },
    });
    await expect(getTotal(full.chart)).toHaveText('152 DOT');
    await expect(full.chart).not.toContainText(TEXT.incompleteNote);
    await captureEvidence(
      page,
      testInfo,
      'Control: both indexers read in full — 152 DOT, no incomplete mark',
      full.chart,
    );

    const { chart } = await openChart({
      polkadot: relay,
      polkadotAssetHub: { recordFault: { kind: 'fail-at-offset', offset: 100, totalCount: 150 } },
    });

    await expect(getTotal(chart)).toHaveText('2 DOT');
    await expect(chart).toContainText(TEXT.incompleteNote);
    expect(indexers.requests()).toEqual(expect.arrayContaining(['polkadotAssetHub:MonthlyRewards@100']));

    await captureEvidence(
      page,
      testInfo,
      'Hub indexer fails on page 2: only the relay 2 DOT, marked incomplete',
      chart,
    );
  });

  test('R213-C04b: an indexer whose row count moves between pages contributes nothing', async () => {
    const testInfo = test.info();
    test.setTimeout(TEST_TIMEOUT);
    describeReleaseCase(testInfo, {
      id: 'R213-C04b',
      pr: '#6089',
      expected:
        'The hub indexer announces 150 rows on page 1 and 151 on page 2: its rows are discarded — total 2 DOT (relay only), marked incomplete.',
    });

    const { chart } = await openChart({
      polkadot: { payouts: [payout('relay-1', 2, 3, 900)] },
      polkadotAssetHub: { recordFault: { kind: 'count-shift', totalCount: 150 } },
    });

    await expect(getTotal(chart)).toHaveText('2 DOT');
    await expect(chart).toContainText(TEXT.incompleteNote);
    expect(indexers.requests()).toEqual(expect.arrayContaining(['polkadotAssetHub:MonthlyRewards@100']));

    await captureEvidence(page, testInfo, 'Row count moved under the walk: hub rows dropped, incomplete mark', chart);
  });

  test('R213-C04c: an indexer that runs into the page limit contributes nothing', async () => {
    const testInfo = test.info();
    test.setTimeout(TEST_TIMEOUT);
    describeReleaseCase(testInfo, {
      id: 'R213-C04c',
      pr: '#6089',
      expected:
        'The hub indexer announces more rows than 100 pages of 100 hold: after the page limit none of its 10,000 rows is counted — total 2 DOT, marked incomplete.',
    });

    const { chart } = await openChart({
      polkadot: { payouts: [payout('relay-1', 2, 3, 900)] },
      polkadotAssetHub: { recordFault: { kind: 'page-limit' } },
    });

    await expect(getTotal(chart)).toHaveText('2 DOT');
    await expect(chart).toContainText(TEXT.incompleteNote);
    const hubPages = indexers.requests().filter((r) => r.startsWith('polkadotAssetHub:MonthlyRewards'));
    expect(hubPages).toHaveLength(100);

    await captureEvidence(page, testInfo, 'Hub indexer cut short by the page limit: 2 DOT, incomplete mark', chart);
  });

  test('R213-C05a: two indexers of the same chain that agree count once', async () => {
    const testInfo = test.info();
    test.setTimeout(TEST_TIMEOUT);
    describeReleaseCase(testInfo, {
      id: 'R213-C05a',
      pr: '#6089',
      expected:
        'Both indexers say they index Polkadot Asset Hub and hold the same payouts (5 DOT + 2 DOT): the chart counts them once — 7 DOT, not 14 DOT — with no incomplete mark.',
    });

    const payouts = [payout('p-1', 5, 2, 1000), payout('p-2', 2, 4, 1001)];
    const { chart } = await openChart({
      polkadot: { genesisHash: GENESIS.polkadotAssetHub, payouts },
      polkadotAssetHub: { payouts },
    });

    await expect(getTotal(chart)).toHaveText('7 DOT');
    await expect(chart).not.toContainText(TEXT.incompleteNote);

    await captureEvidence(page, testInfo, 'Same chain, same payouts: counted once — 7 DOT', chart);
  });

  test('R213-C05b: two indexers of the same chain that disagree leave the payout out', async () => {
    const testInfo = test.info();
    test.setTimeout(TEST_TIMEOUT);
    describeReleaseCase(testInfo, {
      id: 'R213-C05b',
      pr: '#6089',
      expected:
        'Both indexers index Polkadot Asset Hub, agree on a 2 DOT payout and disagree on another (5 DOT vs 7 DOT): the disputed one is left out — 2 DOT — and the history is marked incomplete.',
    });

    const { chart } = await openChart({
      polkadot: {
        genesisHash: GENESIS.polkadotAssetHub,
        payouts: [payout('p-1', 7, 2, 1000), payout('p-2', 2, 4, 1001)],
      },
      polkadotAssetHub: { payouts: [payout('p-1', 5, 2, 1000), payout('p-2', 2, 4, 1001)] },
    });

    await expect(getTotal(chart)).toHaveText('2 DOT');
    await expect(chart).toContainText(TEXT.incompleteNote);

    await captureEvidence(page, testInfo, 'Same chain, disputed payout dropped: 2 DOT, incomplete mark', chart);
  });

  test('R213-C05c: indexers of different chains are summed', async () => {
    const testInfo = test.info();
    test.setTimeout(TEST_TIMEOUT);
    describeReleaseCase(testInfo, {
      id: 'R213-C05c',
      pr: '#6089',
      expected:
        'The relay indexer (Polkadot) and the hub indexer (Polkadot Asset Hub) each hold a payout with the same record id (5 DOT and 3 DOT): payouts of different chains add up — 8 DOT, no incomplete mark.',
    });

    const { chart } = await openChart({
      polkadot: { payouts: [payout('p-1', 5, 2, 1000)] },
      polkadotAssetHub: { payouts: [payout('p-1', 3, 2, 1000)] },
    });

    await expect(getTotal(chart)).toHaveText('8 DOT');
    await expect(chart).not.toContainText(TEXT.incompleteNote);

    await captureEvidence(page, testInfo, 'Different chains: 5 DOT + 3 DOT = 8 DOT', chart);
  });
});
