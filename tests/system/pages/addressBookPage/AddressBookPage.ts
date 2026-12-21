import { type Locator, expect } from '@playwright/test';
import { step } from 'allure-js-commons';

import { TEST_IDS } from '@/shared/constants';
import { endsWithName, waitForAnimations } from '../../utils/locatorHelpers';
import { navigateInApp } from '../../utils/seedApp';
import { codePoints } from '../../utils/textHelpers';
import { BasePage } from '../BasePage';
import { type AddressBookPageElements } from '../_elements/AddressBookPageElements';

const DIALOG_OPEN_TIMEOUT_MS = 2_000;
const CREATE_CONTACT_RETRY_TIMEOUT_MS = 15_000;

/** The Address Book: local contacts, the backend's ("External source") and their
forms. */
export class AddressBookPage extends BasePage<AddressBookPageElements> {
  /**
   * In-app navigation (a full load would re-race the route guard while wallets
   * load).
   */
  public async open(): Promise<this> {
    await step('Open the Address Book', async () => {
      await this.page.getByTestId(TEST_IDS.COMMON.WALLET_BUTTON).waitFor();
      await navigateInApp(this.page, this.pageElements.url);
      await this.addContactButton().waitFor();
    });

    return this;
  }

  /** The header button; its accessible name starts with the icon name. */
  public addContactButton(): Locator {
    return this.page.getByRole('main').getByRole('button', { name: endsWithName(this.pageElements.addContactButton) });
  }

  /** A contact row whose shown name is exactly `name` (no hidden characters). */
  public contactRow(name: string): Locator {
    return this.page.getByRole('listitem').filter({ has: this.page.getByText(name, { exact: true }) });
  }

  public async openExternalSource(): Promise<void> {
    await step('Open the External source tab', async () => {
      await this.page.getByRole('tab', { name: this.pageElements.externalSourceTab }).click();
    });
  }

  public async openCreateContact(): Promise<void> {
    await step('Open the Add contact form', async () => {
      // Right after a contact is saved the closing dialog can still swallow the click.
      await expect(async () => {
        await this.addContactButton().click();
        await expect(this.nameInput()).toBeVisible({ timeout: DIALOG_OPEN_TIMEOUT_MS });
      }).toPass({ timeout: CREATE_CONTACT_RETRY_TIMEOUT_MS });
      await waitForAnimations(this.createContactDialog());
    });
  }

  public nameInput(): Locator {
    return this.page.getByPlaceholder(this.pageElements.contactNamePlaceholder);
  }

  public addressInput(): Locator {
    return this.page.getByPlaceholder(this.pageElements.contactAddressPlaceholder);
  }

  public submitButton(): Locator {
    return this.createContactDialog().getByRole('button', { name: endsWithName(this.pageElements.addContactButton) });
  }

  public createContactDialog(): Locator {
    return this.page.getByRole('dialog');
  }

  /** The form's "name already in use" error. */
  public nameExistsError(): Locator {
    return this.createContactDialog().getByText(this.pageElements.contactNameExistsError, { exact: true });
  }

  public emptySearchLabel(): Locator {
    return this.page.getByText(this.pageElements.emptySearchLabel, { exact: true });
  }

  public importSuccessToast(): Locator {
    return this.page.getByText(this.pageElements.importSuccessToast, { exact: true });
  }

  public async fillContact(name: string, address: string): Promise<void> {
    await step(`Fill the contact form: name ${codePoints(name)}`, async () => {
      await this.nameInput().fill(name);
      await this.addressInput().fill(address);
    });
  }

  public async search(query: string): Promise<void> {
    await step(`Search contacts: ${codePoints(query)}`, async () => {
      await this.page.getByPlaceholder(this.pageElements.searchPlaceholder, { exact: true }).fill(query);
    });
  }

  public async importFile(fileName: string, contacts: { name: string; address: string }[]): Promise<void> {
    await step(`Import ${fileName} with ${contacts.length} contacts`, async () => {
      await this.page.getByLabel(this.pageElements.importButton, { exact: true }).setInputFiles({
        name: fileName,
        mimeType: 'application/json',
        buffer: Buffer.from(JSON.stringify(contacts), 'utf8'),
      });
    });
  }
}
