import { type Page } from '@playwright/test';
import { step } from 'allure-js-commons';

import { TEST_IDS } from '@/shared/constants';
import { AccountNameType, AccountType } from '@/shared/core/types/account';
import { CryptoType } from '@/shared/core/types/general';
import { SigningType, WalletType } from '@/shared/core/types/wallet';
import { LoginPageElements } from '../pages/_elements/LoginPageElements';

import { blockRpcWebsockets } from './blockWebsockets';
import { injectDataInDatabase } from './interactWithDatabase';

/**
 * Starting the app on a prepared state: wallets, accounts and other rows are
 * written straight into its IndexedDB, then the page is reloaded so the app
 * boots on them.
 */

/** Keys of persisted effector stores in `spektr-cache` → `effector`. */
export const EFFECTOR_CACHE_KEYS = {
  /** Multisig operations served until a chain has been read live. */
  multisigOperations: 'multisig-operations',
  /** URL of the paired address-book backend (`aggregates/backend`). */
  addressBookBackendUrl: 'address-book-backend-url',
} as const;

// `injectDataInDatabase` does not wait for its transactions to commit.
const DATABASE_SETTLE_MS = 2_000;

/** Gives `injectDataInDatabase` writes time to commit before a reload. */
export async function waitForDatabaseWrites(page: Page): Promise<void> {
  await page.waitForTimeout(DATABASE_SETTLE_MS);
}

type AccountRef = { accountId: string; name: string };

export const vaultWalletRow = (id: number, name: string) => ({
  id,
  name,
  type: WalletType.POLKADOT_VAULT,
  signingType: SigningType.POLKADOT_VAULT,
});

/**
 * A Polkadot Vault wallet of one exported key (single shard), as the Vault
 * pairing writes it. Its base account signs, unlike a multi-key Vault's.
 */
export const singleShardVaultWalletRow = (id: number, name: string, rootAccountId: string) => ({
  id,
  name,
  rootAccountId,
  type: WalletType.SINGLE_PARITY_SIGNER,
  signingType: SigningType.PARITY_SIGNER,
});

export const multisigWalletRow = (id: number, name: string) => ({
  id,
  name,
  type: WalletType.MULTISIG,
  signingType: SigningType.MULTISIG,
});

export const extensionWalletRow = (id: number, name: string) => ({
  id,
  name,
  type: WalletType.POLKADOT_EXTENSION,
  signingType: SigningType.EXTENSION,
});

/**
 * The fields every universal (all-chain) account row has. The name is one the
 * user gave, not a generated one, so it is shown as is (a generated name falls
 * back to the address).
 */
const universalAccountRow = (walletId: number, account: AccountRef) => ({
  id: `${walletId} ${account.accountId} universal`,
  accountId: account.accountId,
  walletId,
  name: account.name,
  nameType: AccountNameType.CUSTOM,
  type: 'universal',
  cryptoType: CryptoType.SR25519,
});

/** The root (base) account of a Polkadot Vault wallet. */
export const vaultBaseAccountRow = (walletId: number, account: AccountRef) => ({
  ...universalAccountRow(walletId, account),
  accountType: AccountType.BASE,
  signingType: SigningType.POLKADOT_VAULT,
});

/** The only account of a single-shard Vault wallet: its key on every chain. */
export const singleShardVaultAccountRow = (walletId: number, account: AccountRef) => ({
  ...universalAccountRow(walletId, account),
  accountType: AccountType.BASE,
  signingType: SigningType.PARITY_SIGNER,
});

/** A chain-bound account of a Polkadot Vault wallet (a shard of one key type). */
export const vaultChainAccountRow = (
  walletId: number,
  account: AccountRef & { chainId: string; keyType: string; derivationPath: string },
) => ({
  id: `${walletId} ${account.accountId} ${account.chainId}`,
  accountId: account.accountId,
  chainId: account.chainId,
  walletId,
  name: account.name,
  nameType: AccountNameType.CUSTOM,
  type: 'chain',
  accountType: AccountType.CHAIN,
  keyType: account.keyType,
  derivationPath: account.derivationPath,
  signingType: SigningType.POLKADOT_VAULT,
  cryptoType: CryptoType.SR25519,
});

export const multisigAccountRow = (
  walletId: number,
  account: AccountRef & { threshold: number; signatories: AccountRef[] },
) => ({
  ...universalAccountRow(walletId, account),
  accountType: AccountType.MULTISIG,
  signingType: SigningType.MULTISIG,
  threshold: account.threshold,
  signatories: account.signatories,
});

/**
 * An account of a browser-extension wallet (`extension` names the injected
 * extension).
 */
export const extensionAccountRow = (walletId: number, account: AccountRef, extension = 'polkadot-js') => ({
  ...universalAccountRow(walletId, account),
  // The extension-wallet feature's own account type, not one of `AccountType`.
  accountType: 'extension',
  signingType: SigningType.EXTENSION,
  extension,
});

/** A contact of the local address book. */
export const localContactRow = (id: string, name: string, account: { address: string; accountId: string }) => ({
  id,
  name,
  address: account.address,
  accountId: account.accountId,
  source: 'local',
});

/**
 * Writes values into `spektr-cache` → `effector`, the idb-keyval store the
 * app's persisted effector stores live in (out-of-line keys), awaiting the
 * commit.
 */
export async function writeEffectorCache(page: Page, values: Record<string, unknown>): Promise<void> {
  await step(`Write ${Object.keys(values).join(', ')} into spektr-cache`, async () => {
    await page.evaluate(async (entries: [string, unknown][]) => {
      const database = await new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open('spektr-cache');
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      await new Promise<void>((resolve, reject) => {
        const transaction = database.transaction('effector', 'readwrite');
        for (const [key, value] of entries) {
          transaction.objectStore('effector').put(value, key);
        }
        transaction.oncomplete = () => resolve();
        transaction.onerror = () => reject(transaction.error);
      });
      database.close();
    }, Object.entries(values));
  });
}

export type SeedState = {
  /** Rows of `spektr` → `wallets`. */
  wallets: unknown[];
  /** Rows of `spektr` → `accounts2`. */
  accounts: unknown[];
  /** Rows of `spektr` → `contacts`. */
  contacts?: unknown[];
  /** Rows of `spektr` → `notifications`. */
  notifications?: unknown[];
  /** Rows of `spektr` → `connections` (see `disabledConnections`). */
  connections?: unknown[];
  /** Values of `spektr-cache` → `effector`, by `EFFECTOR_CACHE_KEYS`. */
  effectorCache?: Record<string, unknown>;
  /** Hosts whose RPC websockets stay open; every other chain's are closed. */
  allowedRpcHosts?: string[];
  /**
   * Leave every RPC websocket open during the app's first, pre-seed load, as a
   * new install's would be, and close them only before the seeded restart. That
   * load connects to the dev chains and stores their runtime metadata; the
   * multi-shard staking case passes only with it (cause not narrowed down).
   */
  openRpcOnFirstLoad?: boolean;
};

/**
 * Closes the RPC websockets (except `allowedRpcHosts`), opens the app once so
 * its databases exist, writes the state and reloads, so the app boots on it.
 * Returns when the shell (wallet button) is rendered; the onboarding guard has
 * then sent the app to its start page.
 */
export async function seedAndBoot(page: Page, state: SeedState): Promise<void> {
  await step('Seed the app state into IndexedDB and boot on it', async () => {
    const allowedHosts = new Set(state.allowedRpcHosts ?? []);
    const blockRpc = () => blockRpcWebsockets(page, (url) => allowedHosts.has(url.host));
    if (!state.openRpcOnFirstLoad) await blockRpc();

    const loginElements = new LoginPageElements();
    await page.goto(loginElements.url);
    await page.getByText(loginElements.onboardingLabel).waitFor();
    if (state.openRpcOnFirstLoad) await blockRpc();

    const tables: [string, unknown[] | undefined][] = [
      ['wallets', state.wallets],
      ['accounts2', state.accounts],
      ['contacts', state.contacts],
      ['notifications', state.notifications],
      ['connections', state.connections],
    ];
    for (const [table, rows] of tables) {
      if (rows?.length) {
        await injectDataInDatabase(page, { database: 'spektr', table, injectingData: rows });
      }
    }
    if (state.effectorCache) {
      await writeEffectorCache(page, state.effectorCache);
    }

    await waitForDatabaseWrites(page);
    // A protected route loaded directly races the route guard while wallets
    // load; reloading onboarding lets the guard send the app on once they are in.
    await page.reload();
    await page.getByTestId(TEST_IDS.COMMON.WALLET_BUTTON).waitFor();
  });
}

/**
 * In-app navigation (no full reload) to a hash route, e.g. `#/operations` or a
 * page's `/#/operations`: a full load of a protected route races the route
 * guard while wallets are still loading.
 */
export async function navigateInApp(page: Page, route: string): Promise<void> {
  const hash = route.includes('#') ? route.slice(route.indexOf('#')) : `#${route}`;

  await step(`Navigate in the app to ${hash}`, async () => {
    await page.evaluate((target) => {
      window.location.hash = target;
    }, hash);
  });
}
