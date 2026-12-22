import { type Locator } from '@playwright/test';
import { step } from 'allure-js-commons';

import { BasePage } from '../BasePage';
import { AssetDetailsModalElements } from '../_elements/AssetDetailsModalElements';
import { type DashboardPageElements } from '../_elements/DashboardPageElements';
import { WalletModalElements } from '../_elements/WalletModalElements';
import { AssetDetailsModalWindow } from '../modals/AssetDetailsModalWindow';
import { WalletModalWindow } from '../modals/WalletModalWindow';

// mirrors BalanceType from the dashboard-portfolio-overview feature lib, which is
// not exported through a barrel reachable from e2e code
type BalanceTypeChip = 'transferable' | 'reserved' | 'locked' | 'vested';

/**
 * Dashboard widgets are wrapped in a dnd-kit sortable container that carries
 * `aria-disabled="true"` outside of edit mode. Playwright's actionability check
 * treats it as a disabled ancestor, so clicks inside the Portfolio Overview
 * widget must be forced. Elements rendered in portals (modals) are not
 * affected.
 */
export class BaseDashboardPage extends BasePage<DashboardPageElements> {
  public async gotoDashboard(): Promise<this> {
    await step('Navigate to Dashboard page', async () => {
      await this.page.goto(this.pageElements.url, { waitUntil: 'domcontentloaded' });
      await this.page
        .getByText(this.pageElements.portfolioOverviewTitle)
        .waitFor({ state: 'visible', timeout: 30_000 });
    });

    return this;
  }

  public getPortfolioTotal(): Locator {
    // parent block holds the widget label and the fiat total below it
    return this.page.getByText(this.pageElements.portfolioOverviewTitle).locator('..');
  }

  /**
   * The footer of the accounts table: the row count, and "Syncing balances..."
   * or the count of accounts whose balances are missing next to it. It is shown
   * once the table has rows to count.
   */
  public getAccountsTableFooter(): Locator {
    return this.page.getByText(this.pageElements.accountsTableFooterPattern).locator('..');
  }

  /**
   * The portfolio card's "syncing" spinner: it sits next to the "Asset
   * allocation" label and fades in and out.
   */
  public getPortfolioSyncingSpinner(): Locator {
    return this.page
      .getByText(this.pageElements.distributionLabel, { exact: true })
      .locator('xpath=following-sibling::span[1]');
  }

  public async openWalletManagement(): Promise<WalletModalWindow> {
    return await step('Open Wallet Management modal', async () => {
      await this.click(this.pageElements.accountButton);

      return new WalletModalWindow(this.page, new WalletModalElements(), this);
    });
  }

  public getBalanceTypeChip(type: BalanceTypeChip): Locator {
    return this.page.getByTestId(`${this.pageElements.balanceTypeChipPrefix}-${type}`);
  }

  public getShowAllButton(): Locator {
    // the dnd-kit widget wrapper is a div[role="button"] whose accessible name
    // swallows the inner labels — target the actual <button> element
    return this.page.locator('button').filter({ hasText: this.pageElements.showAllLabel });
  }

  public getHoldingRows(): Locator {
    return this.page.getByTestId(this.pageElements.holdingRow);
  }

  public async clickBalanceTypeChip(type: BalanceTypeChip): Promise<this> {
    await step(`Click "${type}" balance type chip`, async () => {
      await this.getBalanceTypeChip(type).click({ force: true });
    });

    return this;
  }

  public async clickShowAll(): Promise<this> {
    await step('Click "Show all" filter reset', async () => {
      await this.getShowAllButton().click({ force: true });
    });

    return this;
  }

  public async switchHoldingsView(view: 'assets' | 'networks'): Promise<this> {
    const label = view === 'assets' ? this.pageElements.assetsToggleLabel : this.pageElements.networksToggleLabel;
    await step(`Switch holdings view to "${label}"`, async () => {
      await this.page.getByRole('button', { name: label, exact: true }).click({ force: true });
    });

    return this;
  }

  public async openFirstHoldingDetails(): Promise<AssetDetailsModalWindow> {
    return await step('Open details of the first holdings row', async () => {
      await this.getHoldingRows().first().click({ force: true });

      const modal = new AssetDetailsModalWindow(this.page, new AssetDetailsModalElements());
      await modal.getDialog().waitFor({ state: 'visible' });

      return modal;
    });
  }
}
