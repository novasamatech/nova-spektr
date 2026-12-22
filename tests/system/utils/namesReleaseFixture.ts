import { type Page } from '@playwright/test';

import {
  type SeedState,
  extensionAccountRow,
  extensionWalletRow,
  localContactRow,
  singleShardVaultAccountRow,
  singleShardVaultWalletRow,
} from './seedApp';

/**
 * Data for the release checks of display names (#6086) and the address-book
 * sign-in message (#6087). Every scenario is hermetic: RPC websockets are
 * closed (`seedAndBoot`) and the address-book backend is answered by
 * `mockAddressBookBackend`.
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

/** A one-account wallet whose account is named like the wallet. */
export type NamesWallet = {
  id: number;
  name: string;
  account: DevAccount;
  kind: 'vault' | 'polkadot-extension';
};

export type NamesContact = {
  id: string;
  name: string;
  account: DevAccount;
};

/** The wallets, their accounts and local contacts as `seedAndBoot` state. */
export const namesState = (wallets: NamesWallet[], contacts: NamesContact[] = []): SeedState => ({
  wallets: wallets.map((wallet) =>
    wallet.kind === 'vault'
      ? singleShardVaultWalletRow(wallet.id, wallet.name, wallet.account.accountId)
      : extensionWalletRow(wallet.id, wallet.name),
  ),
  accounts: wallets.map((wallet) => {
    const account = { accountId: wallet.account.accountId, name: wallet.name };

    return wallet.kind === 'vault'
      ? singleShardVaultAccountRow(wallet.id, account)
      : extensionAccountRow(wallet.id, account);
  }),
  contacts: contacts.map((contact) => localContactRow(contact.id, contact.name, contact.account)),
});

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
