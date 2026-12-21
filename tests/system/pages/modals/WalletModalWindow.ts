import { type Locator, type Page } from '@playwright/test';
import { step } from 'allure-js-commons';

import { TEST_IDS } from '@/shared/constants';
import { endsWithName, waitForAnimations } from '../../utils/locatorHelpers';
import { BaseModal } from '../BaseModalWindow';
import { type BasePage } from '../BasePage';
import { MultisigModalElements } from '../_elements/MultisigModalElements';
import { type WalletModalElements } from '../_elements/WalletModalElements';
import { DelegateAuthorityModalWindow } from '../modals/DelegateAuthorityModalWindow';

import { MultisigModalWindow } from './MultisigModalWindow';

export class WalletModalWindow extends BaseModal<WalletModalElements> {
  public previousPage: BasePage;

  constructor(page: Page, pageElements: WalletModalElements, previousPage: BasePage) {
    super(page, pageElements);
    this.previousPage = previousPage;
  }

  public async openWalletModalWindow(): Promise<WalletModalWindow> {
    await step('Open wallet modal window', async () => {
      await this.previousPage.click(this.previousPage.pageElements.url);
    });

    return this;
  }

  public async openMultisigCreationModalWindow(): Promise<MultisigModalWindow> {
    await step('Open Multisig creation widget', async () => {
      await this.page.getByTestId(TEST_IDS.ADD_BUTTON).click();
      await this.page.getByRole('menuitem', { name: 'Multisig' }).click();
    });

    return new MultisigModalWindow(this.page, new MultisigModalElements(), this.previousPage);
  }

  public async searchWallet(walletname: string): Promise<WalletModalWindow> {
    return await step(`Search wallet ${walletname} in wallets list`, async () => {
      await this.page.getByTestId(TEST_IDS.WALLET_MANAGEMENT.WALLET_SEARCH).fill(walletname);

      return this;
    });
  }

  public async selectWallet(walletname: string): Promise<WalletModalWindow> {
    return await step(`Select wallet ${walletname} from the wallets list`, async () => {
      await this.page
        .getByTestId(TEST_IDS.WALLET_MANAGEMENT.WALLET_ITEM)
        .filter({ hasText: walletname })
        .first()
        .click();

      return this;
    });
  }

  public async openWalletDetails(walletName: string): Promise<WalletModalWindow> {
    return await step(`Open wallet details modal for ${walletName} from the wallets list`, async () => {
      await this.searchWallet(walletName);
      await this.page.getByTestId(TEST_IDS.WALLET_MANAGEMENT.DROPDOWN_ACTIONS).click();
      await this.page.getByTestId(TEST_IDS.WALLET_MANAGEMENT.DROPDOWN_ITEM_VIEW_DETAILS).click();

      return this;
    });
  }

  public async openDelegateProxyModal(walletName: string): Promise<DelegateAuthorityModalWindow> {
    return await step(`Open delegate proxy modal for ${walletName} from the wallets list`, async () => {
      await this.searchWallet(walletName);
      await this.page.getByTestId(TEST_IDS.WALLET_MANAGEMENT.DROPDOWN_ACTIONS).click();
      await this.page.getByTestId(TEST_IDS.WALLET_MANAGEMENT.DROPDOWN_ITEM_DELEGATE).click();

      return new DelegateAuthorityModalWindow(this.page, this);
    });
  }

  public async closeWalletManagement(): Promise<BasePage> {
    return await step('Close Wallet Management modal', async () => {
      await this.page.getByTestId(TEST_IDS.COMMON.WALLET_BUTTON).click({ force: true });

      await this.page
        .getByTestId(TEST_IDS.WALLET_MANAGEMENT.WALLET_SEARCH)
        .waitFor({ state: 'hidden', timeout: 15000 })
        .catch(() => {});

      return this.previousPage;
    });
  }

  public async searchAndSelectWallet(walletname: string): Promise<BasePage> {
    return await step(`Search and select wallet ${walletname} in the list of wallets`, async () => {
      await this.searchWallet(walletname);
      await this.selectWallet(walletname);
      await this.closeWalletManagement();

      return this.previousPage;
    });
  }

  /**
   * Opens an item of a wallet's actions menu ("Rename", "Create pure proxy"…).
   * The list is searched first, so `walletName` may be any part of the name.
   */
  public async openWalletAction(walletName: string, actionName: string): Promise<WalletModalWindow> {
    return await step(`Open "${actionName}" of wallet ${walletName}`, async () => {
      await this.searchWallet(walletName);
      await this.page
        .getByTestId(TEST_IDS.WALLET_MANAGEMENT.WALLET_ITEM)
        .filter({ hasText: walletName })
        .first()
        // The actions button is a sibling of the wallet item, not inside it.
        .locator('..')
        .getByTestId(TEST_IDS.WALLET_MANAGEMENT.DROPDOWN_ACTIONS)
        .click();
      // Menu items carry their icon name in front of the label.
      await this.page.getByRole('menuitem', { name: endsWithName(actionName) }).click();

      return this;
    });
  }

  public renameDialog(): Locator {
    return this.page
      .getByRole('dialog')
      .filter({ has: this.page.getByPlaceholder(this.pageElements.renamePlaceholder) });
  }

  public async openRename(walletName: string): Promise<WalletModalWindow> {
    return await step(`Open Rename for wallet "${walletName}"`, async () => {
      await this.openWalletAction(walletName, this.pageElements.renameAction);
      await this.renameDialog().getByPlaceholder(this.pageElements.renamePlaceholder).waitFor();
      await waitForAnimations(this.renameDialog());

      return this;
    });
  }

  public async submitRename(name: string): Promise<void> {
    await step(`Submit the wallet name "${name}"`, async () => {
      await this.renameDialog().getByPlaceholder(this.pageElements.renamePlaceholder).fill(name);
      await this.renameDialog().getByRole('button', { name: this.pageElements.renameSaveButton, exact: true }).click();
    });
  }

  public walletNameExistsError(): Locator {
    return this.renameDialog().getByText(this.pageElements.walletNameExistsError, { exact: true });
  }
}
