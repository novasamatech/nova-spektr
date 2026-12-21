import { type Locator, type Page, expect, test } from '@playwright/test';

import { DashboardPageElements } from '../../../pages/_elements/DashboardPageElements';
import { BaseDashboardPage } from '../../../pages/dashboardPage/BaseDashboardPage';
import { describeReleaseCase } from '../../../utils/releaseEvidence';
import { captureEvidence } from '../../../utils/stakingReleaseEvidence';
import { type ReleaseSession, CHAIN_IDS, openReleaseSession } from '../../../utils/stakingReleaseSession';

/**
 * #6081 — the dashboard waits for the balances of every selected account on
 * every connected chain, says "Syncing balances..." while a chain is on its
 * way, and names the accounts still missing once the 30 s wait runs out.
 *
 * Live chains: Polkadot and Polkadot Asset Hub are the only enabled networks,
 * every other one is disabled before the app starts. The wallet is the Polkadot
 * Treasury, which holds DOT on both. "A chain whose balances never arrive" is
 * Asset Hub behind a proxy that keeps the connection but swallows its storage
 * subscriptions — balances are read through them.
 */

test.describe.configure({ mode: 'default' });

const LIVE_DATA_TIMEOUT = 120_000;
/** `BALANCE_COVERAGE_TIMEOUT_MS` (30 s) plus room for the render. */
const COVERAGE_WAIT_TIMEOUT = 45_000;

const TREASURY = { name: 'release_coverage', address: '13UVJyLnbVp9RBZYFwFGyDvVd1y27Tt8tkntv6Q7JVPhFsTB' };

const elements = new DashboardPageElements();

const TEXT = {
  accountsTitle: 'Accounts',
  syncing: 'Syncing balances...',
  missingOne: 'Balances of 1 account have not loaded yet',
  missingPrefix: 'Balances of',
  showingPattern: /Showing \d+ of \d+ rows in \d+ accounts?/,
};

/**
 * The accounts table widget: the column holding the "Accounts" title and the
 * export button.
 */
const getAccountsTable = (page: Page): Locator =>
  page
    .locator('div.flex.flex-col')
    .filter({ has: page.getByText(TEXT.accountsTitle, { exact: true }) })
    .filter({ has: page.getByRole('button', { name: 'Export CSV', exact: true }) })
    .last();

const getTableFooter = (table: Locator): Locator => table.locator('> div').last();

/**
 * The card's "syncing" spinner sits next to its "Asset allocation" label and
 * fades in and out.
 */
const getCardSpinner = (page: Page): Locator =>
  page.getByText(elements.distributionLabel, { exact: true }).locator('xpath=following-sibling::span[1]');

test.describe('Release 2.13 — dashboard waits for every connected chain', { tag: ['@release-2.13'] }, () => {
  let session: ReleaseSession | undefined;

  test.afterEach(async () => {
    await session?.close();
    session = undefined;
  });

  test('R213-C06: a connected chain whose balances never arrive is shown as syncing, then counted as missing', async ({
    browser,
    baseURL,
  }, testInfo) => {
    test.setTimeout(420_000);
    describeReleaseCase(testInfo, {
      id: 'R213-C06',
      pr: '#6081',
      expected:
        'With Polkadot answering and Asset Hub still connecting, the table is shown. When Asset Hub connects but never answers for balances, the table stays shown with "Syncing balances..." and the portfolio card shows its syncing spinner; after the 30 s wait both read "Balances of 1 account have not loaded yet" and the syncing state ends.',
    });

    session = await openReleaseSession({
      browser,
      baseURL: baseURL ?? '',
      wallet: TREASURY,
      // Asset Hub is enabled but its sockets are refused until the relay balances are on screen.
      enabledChains: { [CHAIN_IDS.polkadot]: 'pass', [CHAIN_IDS.polkadotAssetHub]: 'refuse' },
    });
    const { page } = session;

    const dashboard = new BaseDashboardPage(page, elements);
    await dashboard.gotoDashboard();
    const table = getAccountsTable(page);
    const footer = getTableFooter(table);

    // --- Polkadot has answered: the table leaves its skeleton.
    await expect(footer).toContainText(TEXT.showingPattern, { timeout: LIVE_DATA_TIMEOUT });
    await expect(dashboard.getPortfolioTotal()).toContainText(/\$[0-9,.]*[1-9]/, { timeout: LIVE_DATA_TIMEOUT });
    await expect(footer).not.toContainText(TEXT.missingPrefix);
    await captureEvidence(page, testInfo, 'Polkadot balances shown while Asset Hub cannot connect yet');

    // --- Asset Hub connects, but its balance subscriptions are never answered.
    session.setSocketMode(CHAIN_IDS.polkadotAssetHub, 'silent-storage');
    await expect
      .poll(() => session?.swallowedStorageRequests() ?? 0, { timeout: LIVE_DATA_TIMEOUT })
      .toBeGreaterThan(0);
    const askedAt = Date.now();

    await expect(footer).toContainText(TEXT.syncing, { timeout: 15_000 });
    await expect(footer).toContainText(TEXT.showingPattern);
    await expect(footer).not.toContainText(TEXT.missingPrefix);
    await expect(getCardSpinner(page)).toHaveCSS('opacity', '1');
    await expect(dashboard.getPortfolioTotal()).not.toContainText(TEXT.missingPrefix);
    await captureEvidence(
      page,
      testInfo,
      'Asset Hub connected but silent: table stays, footer says "Syncing balances..."',
    );

    // --- The wait runs out: the account is named as missing, the syncing state ends.
    await expect(footer).toContainText(TEXT.missingOne, { timeout: COVERAGE_WAIT_TIMEOUT });
    const waitedMs = Date.now() - askedAt;
    await expect(footer).not.toContainText(TEXT.syncing);
    await expect(dashboard.getPortfolioTotal()).toContainText(TEXT.missingOne);
    await expect(getCardSpinner(page)).toHaveCSS('opacity', '0');
    // The count appears only once the 30 s wait has passed, not earlier.
    expect(waitedMs).toBeGreaterThanOrEqual(25_000);
    await captureEvidence(
      page,
      testInfo,
      `After the 30 s wait (${Math.round(waitedMs / 1000)} s): "Balances of 1 account have not loaded yet" in the table and on the card`,
    );
  });

  test('R213-C07: a disabled chain is neither waited for nor announced', async ({ browser, baseURL }, testInfo) => {
    test.setTimeout(300_000);
    describeReleaseCase(testInfo, {
      id: 'R213-C07',
      pr: '#6081',
      expected:
        'With only Polkadot enabled (Asset Hub and every other network disabled), the table and the card settle on the Polkadot balances: no "Syncing balances...", and no missing count even after the 30 s wait.',
    });

    session = await openReleaseSession({
      browser,
      baseURL: baseURL ?? '',
      wallet: TREASURY,
      enabledChains: { [CHAIN_IDS.polkadot]: 'pass' },
    });
    const { page } = session;

    const dashboard = new BaseDashboardPage(page, elements);
    await dashboard.gotoDashboard();
    const table = getAccountsTable(page);
    const footer = getTableFooter(table);

    await expect(footer).toContainText(TEXT.showingPattern, { timeout: LIVE_DATA_TIMEOUT });
    const shownAt = Date.now();
    await expect(dashboard.getPortfolioTotal()).toContainText(/\$[0-9,.]*[1-9]/, { timeout: LIVE_DATA_TIMEOUT });
    await expect(footer).not.toContainText(TEXT.syncing);
    await expect(footer).not.toContainText(TEXT.missingPrefix);
    await captureEvidence(page, testInfo, 'Only Polkadot enabled: settled table, no syncing note');

    // Past the 30 s wait of the selection: nothing is reported missing.
    await page.waitForTimeout(Math.max(0, 35_000 - (Date.now() - shownAt)));
    await expect(footer).toContainText(TEXT.showingPattern);
    await expect(footer).not.toContainText(TEXT.syncing);
    await expect(footer).not.toContainText(TEXT.missingPrefix);
    await expect(dashboard.getPortfolioTotal()).not.toContainText(TEXT.missingPrefix);
    await expect(getCardSpinner(page)).toHaveCSS('opacity', '0');
    await captureEvidence(page, testInfo, '35 s later: still no syncing note and no missing count');
  });
});
