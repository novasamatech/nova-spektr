import { type Locator, type Page, type Request, expect } from '@playwright/test';
import { step } from 'allure-js-commons';

import { TEST_IDS } from '@/shared/constants';
import { LoginPageElements } from '../pages/_elements/LoginPageElements';

import { injectDataInDatabase } from './interactWithDatabase';

/**
 * Helpers for the release checks of display names (#6086) and the address-book
 * sign-in message (#6087). Every scenario is hermetic: RPC websockets are
 * closed and the address-book backend is answered by `page.route`.
 */

// Well-known Substrate development accounts (generic prefix 42) with their account ids.
export const DEV_ACCOUNTS = {
  alice: {
    address: '5GrwvaEF5zXb26Fz9rcQpDWS57CtERHpNehXCPcNoHGKutQY',
    accountId: '0xd43593c715fdd31c61141abd04a99fd6822c8558854ccde39a5684e7a56da27d',
  },
  bob: {
    address: '5FHneW46xGXgs5mUiveU4sbTyGBzmstUspZC92UhjJM694ty',
    accountId: '0x8eaf04151687736326c9fea17e25fc5287613693c912909cb226aa4794f26a48',
  },
  charlie: {
    address: '5FLSigC9HGRKVhB9FiEo4Y3koPsNmBmLJbpXg2mp1hXcS59Y',
    accountId: '0x90b5ab205c6974c9ea841be688864633dc9ca8a357843eeacf2314649965fe22',
  },
  dave: {
    address: '5DAAnrj7VHTznn2AWBemMuyBwZWs6FNFjdyVXUeYum3PTXFy',
    accountId: '0x306721211d5404bd9da88e0204360a1a9ab8b87c66c1bc2fcdd37f3c2222cc20',
  },
  eve: {
    address: '5HGjWAeFDfFCWPsjFQdVV2Msvz2XtMktvgocEZcCj68kUMaw',
    accountId: '0xe659a7a1628cdd93febc04a4e0646ea20e9f5f0ce097d9a05290d4a9e054df4e',
  },
  ferdie: {
    address: '5CiPPseXPECbkjWCa6MnjNokrgYjMqmKndv2rSnekmSK2DjL',
    accountId: '0x1cbd2d43530a44705ad088af313e18f80b53ef16b36177cd4b77b846f2a5f07c',
  },
} as const;

export type DevAccount = (typeof DEV_ACCOUNTS)[keyof typeof DEV_ACCOUNTS];

// Real UI copy from `src/renderer/shared/i18n/locales/en.json`.
export const UI_TEXT = {
  addContactButton: 'Add contact', // addressBook.createContact.addContactButton
  contactNamePlaceholder: 'Enter name', // addressBook.createContact.namePlaceholder
  contactAddressPlaceholder: 'Enter or paste an address', // addressBook.createContact.accountIdPlaceholder
  contactNameExists: 'Name already in use', // addressBook.createContact.nameExistsError
  searchPlaceholder: 'Search', // addressBook.searchPlaceholder
  emptySearch: 'No contact with entered name were found', // addressBook.contactList.emptySearchLabel
  importButton: 'Import', // addressBook.importContacts.button
  importSuccess: 'Contacts imported', // addressBook.importContacts.success
  externalSourceTab: 'External source', // addressBook.backendConfiguration.buttonLabel
  renameAction: 'Rename', // walletDetails.common.renameButton
  renamePlaceholder: 'Enter wallet name', // walletDetails.common.renameWallet
  renameSave: 'Save', // walletDetails.common.renameSaveButton
  walletNameExists: 'This wallet name already exists', // walletDetails.common.nameExistsError
  walletRenamed: 'Wallet renamed', // walletDetails.common.renameWalletSuccessTitle
  messageToSignLabel: 'Message to sign', // signing.messageToSignLabel
  scanQrTitle: 'Scan with Polkadot Vault', // addressBook.auth.scanQrTitle
  signingInProgress: 'Signing...', // signing.signingInProgress
  authErrorTitle: 'Authentication failed', // addressBook.auth.errorTitle
  // addressBook.auth.unsupportedSignInFormat
  unsupportedSignInFormat:
    'This server doesn’t support the sign-in format this app requires. The server has to be updated before you can sign in.',
} as const;

// ---------------------------------------------------------------------------
// Seeding
// ---------------------------------------------------------------------------

export type SeedWallet = {
  id: number;
  name: string;
  account: DevAccount;
  kind: 'vault' | 'polkadot-extension';
};

export type SeedContact = {
  id: string;
  name: string;
  account: DevAccount;
};

const walletRow = (wallet: SeedWallet) =>
  wallet.kind === 'vault'
    ? { id: wallet.id, name: wallet.name, signingType: 'signing_ps', type: 'wallet_sps' }
    : { id: wallet.id, name: wallet.name, signingType: 'signing_ext', type: 'wallet_polkadot_ext' };

const accountRow = (wallet: SeedWallet) => {
  const base = {
    id: `${wallet.id} ${wallet.account.accountId} universal`,
    walletId: wallet.id,
    accountId: wallet.account.accountId,
    name: wallet.name,
    type: 'universal',
    cryptoType: 0,
  };

  return wallet.kind === 'vault'
    ? { ...base, signingType: 'signing_pv', accountType: 'base' }
    : { ...base, signingType: 'signing_ext', accountType: 'extension', extension: 'polkadot-js' };
};

/**
 * Writes wallets, local contacts and persisted effector stores (`spektr-cache`)
 * into the app's IndexedDB on the onboarding page, then reloads so the app
 * starts from that state.
 */
export async function seedAppState(
  page: Page,
  seed: { wallets: SeedWallet[]; contacts?: SeedContact[]; persistedStores?: Record<string, unknown> },
): Promise<void> {
  await step('Seed wallets, contacts and persisted stores into IndexedDB', async () => {
    const loginElements = new LoginPageElements();
    await page.goto(loginElements.url);
    await page.getByText(loginElements.onboardingLabel).waitFor();

    await injectDataInDatabase(page, {
      database: 'spektr',
      table: 'wallets',
      injectingData: seed.wallets.map(walletRow),
    });
    await injectDataInDatabase(page, {
      database: 'spektr',
      table: 'accounts2',
      injectingData: seed.wallets.map(accountRow),
    });
    if (seed.contacts?.length) {
      await injectDataInDatabase(page, {
        database: 'spektr',
        table: 'contacts',
        injectingData: seed.contacts.map((contact) => ({
          id: contact.id,
          name: contact.name,
          address: contact.account.address,
          accountId: contact.account.accountId,
          source: 'local',
        })),
      });
    }
    if (seed.persistedStores) {
      await page.evaluate(async (entries: [string, unknown][]) => {
        const db = await new Promise<IDBDatabase>((resolve, reject) => {
          const request = indexedDB.open('spektr-cache');
          request.onsuccess = () => resolve(request.result);
          request.onerror = () => reject(request.error);
        });
        await new Promise<void>((resolve, reject) => {
          const tx = db.transaction('effector', 'readwrite');
          for (const [key, value] of entries) {
            tx.objectStore('effector').put(value, key);
          }
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error);
        });
        db.close();
      }, Object.entries(seed.persistedStores));
    }

    // injectDataInDatabase does not wait for its transactions to commit.
    await page.waitForTimeout(2000);
    await page.reload();
    await page.getByTestId(TEST_IDS.COMMON.WALLET_BUTTON).waitFor();
  });
}

/** Local contacts exactly as stored in IndexedDB (`spektr` → `contacts`). */
export async function readStoredContacts(page: Page): Promise<{ name: string; accountId: string; source: string }[]> {
  return page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('spektr');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const rows = await new Promise<{ name: string; accountId: string; source: string }[]>((resolve, reject) => {
      const request = db.transaction('contacts', 'readonly').objectStore('contacts').getAll();
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    db.close();

    return rows;
  });
}

/** Wallet names exactly as stored in IndexedDB (`spektr` → `wallets`). */
export async function readStoredWalletNames(page: Page): Promise<Record<number, string>> {
  return page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('spektr');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const rows = await new Promise<{ id: number; name: string }[]>((resolve, reject) => {
      const request = db.transaction('wallets', 'readonly').objectStore('wallets').getAll();
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    db.close();

    return Object.fromEntries(rows.map((row) => [row.id, row.name]));
  });
}

/**
 * Code points of a string, for readable assertion messages about invisible
 * characters.
 */
export const codePoints = (value: string): string =>
  [...value].map((char) => `U+${char.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')}`).join(' ');

/**
 * Buttons with an icon get the icon name in front of their accessible name
 * ("add Add contact"), so they are matched by the end of the name.
 */
export const endsWith = (text: string): RegExp => new RegExp(`${text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`);

// ---------------------------------------------------------------------------
// Address book page
// ---------------------------------------------------------------------------

export class NamesAddressBookPage {
  constructor(private readonly page: Page) {}

  /**
   * In-app navigation (a full load would re-race the route guard while wallets
   * load).
   */
  public async open(): Promise<void> {
    await step('Open the Address Book', async () => {
      await this.page.getByTestId(TEST_IDS.COMMON.WALLET_BUTTON).waitFor();
      await this.page.evaluate(() => {
        window.location.hash = '#/address-book';
      });
      await this.addContactButton().waitFor();
    });
  }

  /** The header button; its accessible name starts with the icon name. */
  public addContactButton(): Locator {
    return this.page.getByRole('main').getByRole('button', { name: endsWith(UI_TEXT.addContactButton) });
  }

  /** A contact row whose shown name is exactly `name` (no hidden characters). */
  public contactRow(name: string): Locator {
    return this.page.getByRole('listitem').filter({ has: this.page.getByText(name, { exact: true }) });
  }

  public async openCreateContact(): Promise<void> {
    await step('Open the Add contact form', async () => {
      // Right after a contact is saved the closing dialog can still swallow the click.
      await expect(async () => {
        await this.addContactButton().click();
        await expect(this.nameInput()).toBeVisible({ timeout: 2_000 });
      }).toPass({ timeout: 15_000 });
      await waitForAnimations(this.createContactDialog());
    });
  }

  public nameInput(): Locator {
    return this.page.getByPlaceholder(UI_TEXT.contactNamePlaceholder);
  }

  public addressInput(): Locator {
    return this.page.getByPlaceholder(UI_TEXT.contactAddressPlaceholder);
  }

  public submitButton(): Locator {
    return this.createContactDialog().getByRole('button', { name: endsWith(UI_TEXT.addContactButton) });
  }

  public createContactDialog(): Locator {
    return this.page.getByRole('dialog');
  }

  public async fillContact(name: string, address: string): Promise<void> {
    await step(`Fill the contact form: name ${codePoints(name)}`, async () => {
      await this.nameInput().fill(name);
      await this.addressInput().fill(address);
    });
  }

  public async search(query: string): Promise<void> {
    await step(`Search contacts: ${codePoints(query)}`, async () => {
      await this.page.getByPlaceholder(UI_TEXT.searchPlaceholder, { exact: true }).fill(query);
    });
  }

  public async importFile(fileName: string, contacts: { name: string; address: string }[]): Promise<void> {
    await step(`Import ${fileName} with ${contacts.length} contacts`, async () => {
      await this.page.getByLabel(UI_TEXT.importButton, { exact: true }).setInputFiles({
        name: fileName,
        mimeType: 'application/json',
        buffer: Buffer.from(JSON.stringify(contacts), 'utf8'),
      });
    });
  }
}

// ---------------------------------------------------------------------------
// Mocked address-book backend
// ---------------------------------------------------------------------------

export type ChallengeBody = Record<string, unknown>;

export type BackendMock = {
  /** Requests the app sent to the mocked backend, in order. */
  requests: { method: string; path: string; body: string | null }[];
};

export type BackendMockOptions = {
  baseUrl: string;
  /** Body of `POST /auth/challenge`. */
  challenge?: ChallengeBody;
  /** Body of `GET /auth/me`; `null` answers 401 (no session). */
  session?: { accountId: string; permissions: string[] } | null;
  /** Raw contacts returned by `GET /contacts`. */
  contacts?: Record<string, unknown>[];
};

const HEALTHY = { status: 'ok', info: { database: { status: 'up' }, blockchain: { status: 'up' } } };

/**
 * Answers every request to the backend origin. Responses carry the CORS headers
 * a real backend sends for a credentialed cross-origin request from the
 * renderer's origin.
 */
export async function mockAddressBookBackend(page: Page, options: BackendMockOptions): Promise<BackendMock> {
  const mock: BackendMock = { requests: [] };
  const backendOrigin = new URL(options.baseUrl).origin;

  await page.route(`${backendOrigin}/**`, (route) => {
    const request: Request = route.request();
    const url = new URL(request.url());
    const appOrigin = request.headers()['origin'] ?? '*';
    const corsHeaders = {
      'access-control-allow-origin': appOrigin,
      'access-control-allow-credentials': 'true',
      'access-control-allow-headers': 'content-type, x-csrf-token',
      'access-control-allow-methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
      'access-control-expose-headers': 'x-csrf-token',
    };

    if (request.method() === 'OPTIONS') {
      return route.fulfill({ status: 204, headers: corsHeaders });
    }

    mock.requests.push({ method: request.method(), path: url.pathname, body: request.postData() });

    const json = (status: number, body: unknown) =>
      route.fulfill({
        status,
        headers: { ...corsHeaders, 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });

    const path = url.pathname.replace(new URL(options.baseUrl).pathname.replace(/\/$/, ''), '');

    switch (path) {
      case '/health':
        return json(200, HEALTHY);
      case '/auth/challenge':
        return json(200, options.challenge ?? {});
      case '/auth/me':
        return options.session ? json(200, options.session) : json(401, { message: 'Unauthorized' });
      case '/auth/logout':
        return json(200, {});
      case '/contacts':
        return json(200, { data: options.contacts ?? [], total: options.contacts?.length ?? 0 });
      default:
        return json(200, {});
    }
  });

  return mock;
}

/**
 * Closes every websocket except the dev server's own (Vite HMR). Called before
 * the first navigation, so the dev server host comes from the run's `baseURL`
 * (the release port), not from the page URL.
 */
export async function blockChains(page: Page, baseURL: string | undefined): Promise<void> {
  if (!baseURL) {
    throw new Error('blockChains: the test has no baseURL');
  }
  const devServerHost = new URL(baseURL).host;

  await step(`Block all websockets except the dev server (${devServerHost})`, async () => {
    await page.routeWebSocket(
      (url) => url.host !== devServerHost,
      (ws) => ws.close(),
    );
  });
}

/**
 * Lets an opening dialog finish its fade-in, so screenshots show it at full
 * opacity.
 */
export async function waitForAnimations(target: Locator): Promise<void> {
  await target.evaluate((element) =>
    Promise.all(element.getAnimations({ subtree: true }).map((animation) => animation.finished)),
  );
}

/** Asserts a locator's text equals `expected` code point for code point. */
export async function expectExactText(locator: Locator, expected: string): Promise<void> {
  await expect
    .poll(async () => codePoints((await locator.textContent()) ?? ''), { timeout: 15_000 })
    .toBe(codePoints(expected));
}
