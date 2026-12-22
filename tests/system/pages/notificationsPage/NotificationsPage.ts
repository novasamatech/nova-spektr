import { type Locator } from '@playwright/test';

import { navigateInApp } from '../../utils/seedApp';
import { BasePage } from '../BasePage';
import { type NotificationsPageElements } from '../_elements/NotificationsPageElements';

/** The Notifications page: one list item per notification, grouped by day. */
export class NotificationsPage extends BasePage<NotificationsPageElements> {
  /**
   * In-app navigation (a full load would re-race the route guard while wallets
   * load).
   */
  public async open(): Promise<this> {
    await navigateInApp(this.page, this.pageElements.url);

    return this;
  }

  public rows(): Locator {
    return this.page.getByRole('listitem');
  }

  public viewOperationButton(row: Locator): Locator {
    return row.getByRole('button', { name: this.pageElements.viewOperationButton });
  }

  /**
   * Rows whose notification could not be drawn: the row boundary replaced their
   * content, so they lack the "View Operation" button every multisig operation
   * notification has.
   */
  public undrawableRows(): Locator {
    return this.rows().filter({
      hasNot: this.page.getByRole('button', { name: this.pageElements.viewOperationButton }),
    });
  }
}
