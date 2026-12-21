import { type Locator } from '@playwright/test';
import { step } from 'allure-js-commons';

import { navigateInApp } from '../../utils/seedApp';
import { BasePage } from '../BasePage';
import { type StakingPageElements } from '../_elements/StakingPageElements';

/** The Staking page: the staking accounts of the selected wallet and the "Manage
stake" actions. */
export class StakingPage extends BasePage<StakingPageElements> {
  /**
   * In-app navigation (a full load would re-race the route guard while wallets
   * load).
   */
  public async open(): Promise<this> {
    await navigateInApp(this.page, this.pageElements.url);

    return this;
  }

  /**
   * The row of a staking account by its shown name: the innermost list item
   * with that name (a wallet's shards are listed inside its own item).
   */
  public accountRow(name: string): Locator {
    return this.page
      .getByRole('listitem')
      .filter({ hasText: name })
      .filter({ hasNot: this.page.getByRole('listitem') });
  }

  /** Ticks the accounts' checkboxes, waiting up to `timeout` for their rows. */
  public async selectAccounts(names: string[], timeout: number): Promise<void> {
    await step(`Select staking accounts ${names.join(', ')}`, async () => {
      for (const name of names) {
        const checkbox = this.accountRow(name).getByRole('checkbox');
        await checkbox.waitFor({ timeout });
        await checkbox.check();
      }
    });
  }

  public async openManageStakeAction(actionName: string): Promise<void> {
    await step(`Open "${actionName}" from Manage stake`, async () => {
      await this.page.getByText(this.pageElements.manageStakeButton).click();
      await this.page.getByText(actionName, { exact: true }).click();
    });
  }
}
