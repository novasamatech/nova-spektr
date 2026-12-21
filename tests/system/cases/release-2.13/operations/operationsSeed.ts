import { type Page } from '@playwright/test';
import { Keyring } from '@polkadot/keyring';
import { u8aToHex } from '@polkadot/util';
import { createKeyMulti, cryptoWaitReady } from '@polkadot/util-crypto';

import { TEST_IDS } from '@/shared/constants';
import { blockRpcWebsockets } from '../../../utils/blockWebsockets';
import { type IndexedDBData, injectDataInDatabase } from '../../../utils/interactWithDatabase';

/**
 * Seeding helpers for the release 2.13 operations/signing cases. Everything a
 * case needs (wallets, accounts, cached multisig operations, notifications) is
 * written straight into the app's IndexedDB before a reload, the same way the
 * `multisig-operations` cases seed their state.
 */

export const POLKADOT_ASSET_HUB_ID = '0x68d56f15f85d3136970ec16946040bc1752654e906147f7e43e9d539d7c3de2f';
export const WESTEND_ASSET_HUB_ID = '0x67f9723393ef76214df0118c34bbbd3dbebc8ed46a10973a8c969d48fe7598c9';

const CRYPTO_TYPE_SR25519 = 0;
const ONBOARDING_URL = '/#/onboarding';
const ONBOARDING_LABEL = 'Add your wallet';
// IndexedDB writes are fire-and-forget in `injectDataInDatabase`.
const DB_SETTLE_MS = 2000;

export type SeedAccount = { seed: string; accountId: string };

const keyring = new Keyring({ type: 'sr25519' });

export const seedAccount = async (seed: string): Promise<SeedAccount> => {
  await cryptoWaitReady();

  return { seed, accountId: u8aToHex(keyring.addFromUri(`//${seed}`).publicKey) };
};

export const deriveMultisigAccountId = (signatories: string[], threshold: number): string => {
  const sorted = [...signatories].sort((a, b) => a.localeCompare(b));

  return u8aToHex(createKeyMulti(sorted, threshold));
};

export const vaultWallet = (id: number, name: string) => ({
  id,
  name,
  signingType: 'signing_pv',
  type: 'wallet_pv',
});

export const multisigWallet = (id: number, name: string) => ({
  id,
  name,
  signingType: 'signing_ms',
  type: 'wallet_ms',
});

export const baseAccountRow = (walletId: number, account: { accountId: string; name: string }) => ({
  id: `${walletId} ${account.accountId} universal`,
  accountId: account.accountId,
  walletId,
  name: account.name,
  // A name the user gave, not a generated one: shown as is.
  nameType: 'custom',
  type: 'universal',
  accountType: 'base',
  signingType: 'signing_pv',
  cryptoType: CRYPTO_TYPE_SR25519,
});

export const multisigAccountRow = (
  walletId: number,
  params: { accountId: string; name: string; threshold: number; signatories: { accountId: string; name: string }[] },
) => ({
  id: `${walletId} ${params.accountId} universal`,
  accountId: params.accountId,
  walletId,
  name: params.name,
  nameType: 'custom',
  type: 'universal',
  accountType: 'multisig',
  signingType: 'signing_ms',
  cryptoType: CRYPTO_TYPE_SR25519,
  threshold: params.threshold,
  signatories: params.signatories,
});

export type CachedOperation = Record<string, unknown> & { id: string };

/**
 * A pending multisig operation in the shape the app caches it (`spektr-cache` →
 * `multisig-operations`), with the depositor's approval.
 */
export const pendingOperation = (params: {
  chainId: string;
  multisigAccountId: string;
  depositor: string;
  callHash: string;
  callData: string | null;
  transaction: { section?: string; method?: string; [key: string]: unknown } | null;
  blockCreated: number;
  indexCreated: number;
  timestamp: number;
}): CachedOperation => {
  const id = `${params.chainId}-${params.callHash}-${params.multisigAccountId}-${params.blockCreated}-${params.indexCreated}`;
  const transaction = params.transaction;

  return {
    id,
    status: 'pending',
    transaction: params.transaction,
    section: transaction?.section ?? null,
    method: transaction?.method ?? null,
    callHash: params.callHash,
    callData: params.callData,
    chainId: params.chainId,
    multisigAccountId: params.multisigAccountId,
    depositor: params.depositor,
    blockCreated: params.blockCreated,
    indexCreated: params.indexCreated,
    timestamp: params.timestamp,
    events: [
      {
        id: `${id}-${params.depositor}-approve`,
        accountId: params.depositor,
        status: 'approve',
        blockCreated: params.blockCreated,
        indexCreated: params.indexCreated,
        timestamp: params.timestamp,
      },
    ],
  };
};

/**
 * Writes one value into an idb-keyval store (out-of-line key), awaiting the
 * commit.
 */
export const writeKeyValue = async (page: Page, database: string, table: string, key: string, value: unknown) => {
  await page.evaluate(
    async ({ database, table, key, value }) => {
      await new Promise<void>((resolve, reject) => {
        const request = indexedDB.open(database);
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
          const transaction = request.result.transaction(table, 'readwrite');
          transaction.objectStore(table).put(value, key);
          transaction.oncomplete = () => resolve();
          transaction.onerror = () => reject(transaction.error);
        };
      });
    },
    { database, table, key, value },
  );
};

export type SeedState = {
  wallets: unknown[];
  accounts: unknown[];
  /** Rows of the `spektr` → `notifications` table. */
  notifications?: unknown[];
  /** Rows of the `spektr` → `connections` table. */
  connections?: unknown[];
  /** Cached multisig operations served while no chain has been fetched live. */
  operations?: CachedOperation[];
  /** Extra idb-keyval values in `spektr-cache` → `effector`. */
  cacheValues?: Record<string, unknown>;
  /** Hosts whose RPC websockets stay open; every other chain is closed. */
  allowedRpcHosts?: string[];
};

const table = (name: string, rows: unknown[]): IndexedDBData => ({
  database: 'spektr',
  table: name,
  injectingData: rows,
});

/**
 * Opens the app once so its databases exist, writes the seeded state, closes
 * every RPC websocket except the allowed hosts, and reloads so the app boots on
 * that state. Returns when the shell (wallet button) is rendered.
 */
export const bootWithSeed = async (page: Page, state: SeedState): Promise<void> => {
  await page.goto(ONBOARDING_URL);
  await page.getByText(ONBOARDING_LABEL).waitFor();

  await injectDataInDatabase(page, table('wallets', state.wallets));
  await injectDataInDatabase(page, table('accounts2', state.accounts));
  if (state.notifications?.length) {
    await injectDataInDatabase(page, table('notifications', state.notifications));
  }
  if (state.connections?.length) {
    await injectDataInDatabase(page, table('connections', state.connections));
  }
  await writeKeyValue(page, 'spektr-cache', 'effector', 'multisig-operations', state.operations ?? []);
  for (const [key, value] of Object.entries(state.cacheValues ?? {})) {
    await writeKeyValue(page, 'spektr-cache', 'effector', key, value);
  }

  const allowed = new Set(state.allowedRpcHosts ?? []);
  await blockRpcWebsockets(page, (url) => allowed.has(url.host));

  await page.waitForTimeout(DB_SETTLE_MS);
  await page.reload();
  await page.getByTestId(TEST_IDS.COMMON.WALLET_BUTTON).waitFor();
};

/**
 * In-app navigation (no full reload): a full load of a protected route races
 * the route guard while wallets are still loading.
 */
export const navigateInApp = async (page: Page, hashPath: string): Promise<void> => {
  await page.evaluate((path) => {
    window.location.hash = path;
  }, hashPath);
};

/** Picks a wallet in the wallet selector by its name, without the search field. */
export const selectWallet = async (page: Page, walletName: string): Promise<void> => {
  await page.getByTestId(TEST_IDS.COMMON.WALLET_BUTTON).click();
  await page.getByTestId(TEST_IDS.WALLET_MANAGEMENT.WALLET_ITEM).filter({ hasText: walletName }).first().click();
  await page.getByTestId(TEST_IDS.COMMON.WALLET_BUTTON).click({ force: true });
  await page.getByTestId(TEST_IDS.WALLET_MANAGEMENT.WALLET_SEARCH).waitFor({ state: 'hidden', timeout: 15_000 });
  await page.getByTestId(TEST_IDS.COMMON.WALLET_BUTTON).filter({ hasText: walletName }).waitFor();
};

/**
 * Accessible name of the sign button: "Sign" or "Sign with <wallet>", after the
 * wallet icon's name ("vault Sign with Polkadot Vault"). Anchoring on `^Sign`
 * matches nothing, which would let "Sign is hidden" assertions pass on their
 * own.
 */
export const SIGN_BUTTON = /(^|\s)Sign( with [\w .]+)?$/;
