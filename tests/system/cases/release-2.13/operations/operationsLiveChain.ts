import { type Page } from '@playwright/test';
import { ApiPromise, WsProvider } from '@polkadot/api';
import { encodeAddress } from '@polkadot/util-crypto';

import { WESTEND_ASSET_HUB_ID } from './operationsSeed';

/**
 * Live-chain fixture for the confirmation cases: the app connects to Westend
 * Asset Hub only (every other dev chain is seeded as DISABLED and its
 * websockets are closed), and the multisig indexer is answered locally.
 *
 * Confirmation screens are reached through the real forms, whose balance rules
 * need funded accounts. Nothing is ever signed or submitted, so the fixture
 * uses the account ids of funded Westend Asset Hub accounts (read-only): a
 * local wallet account only needs an id with a balance for the form to pass its
 * checks. The multisig wallet row is given a funded account id as well; the app
 * takes a multisig's address and signatories from the stored row, so the
 * confirmation, the call it wraps and its duplicate check are the real ones.
 */

const CHAINS_URL = `https://raw.githubusercontent.com/novasamatech/nova-spektr-utils/main/chains/v2/${
  process.env.CHAINS_FILE || 'chains_dev'
}.json`;

export const WESTEND_ASSET_HUB_NODE = 'wss://westend-asset-hub-rpc.polkadot.io';
export const WESTEND_ASSET_HUB_HOST = new URL(WESTEND_ASSET_HUB_NODE).host;
export const WESTEND_ASSET_HUB_NAME = 'Westend Asset Hub (TESTNET)';
export const WESTEND_SS58_PREFIX = 42;
export const WND = 10n ** 12n;

/**
 * Funded Westend Asset Hub accounts (~200k+ WND each at the time of writing),
 * used read-only.
 */
export const FUNDED_ACCOUNT_IDS = [
  '0x24568ddae125547961108c38192bd11a952920a0a883f93757ad5d36da050240',
  '0x9012680a17028d3858a218e56925c00f710a647cdda3560c3ffa803be8fb5f71',
  '0x02916907f9a5e989c3a89b7d1a998ecb73a19dc280f5b47518ead60d0782f251',
  '0xa8d268f3633a2092483ddc2569a3c8b51dfda2ad61153318fabf35e34589ee4d',
  '0x446433f27c5f29f6c07207747e6301b07ce66a7e5111de52e942469ed780385d',
  '0x4e291e2e022a8e0018f8715d53e5889d3903df874b09fed3901445469f474f10',
] as const;

const INDEXER_ORIGIN = 'https://subquery-accounts-prod.novasama-tech.org';

export const toWestendAddress = (accountId: string): string => encodeAddress(accountId, WESTEND_SS58_PREFIX);

export const connectWestendAssetHub = async (): Promise<ApiPromise> => {
  return ApiPromise.create({ provider: new WsProvider(WESTEND_ASSET_HUB_NODE), noInitWarn: true });
};

/**
 * `connections` rows that turn every dev chain but the kept one off, so a fresh
 * profile does not try to connect ~30 chains at once.
 */
let devChainIds: Promise<string[]> | null = null;

const fetchDevChainIds = async (attempts = 3): Promise<string[]> => {
  for (let attempt = 1; ; attempt += 1) {
    try {
      const response = await fetch(CHAINS_URL, { signal: AbortSignal.timeout(20_000) });
      if (!response.ok) throw new Error(`${CHAINS_URL}: HTTP ${response.status}`);
      const chains: { chainId: string }[] = await response.json();

      return chains.map((chain) => chain.chainId);
    } catch (error) {
      if (attempt >= attempts) throw error;
    }
  }
};

export const disabledConnectionsExcept = async (keptChainId: string = WESTEND_ASSET_HUB_ID) => {
  // The list is the same for every case of a run: fetch it once, retrying a slow network.
  devChainIds ??= fetchDevChainIds().catch((error: unknown) => {
    devChainIds = null;
    throw error;
  });
  const chainIds = await devChainIds;

  return chainIds
    .filter((chainId) => chainId !== keptChainId)
    .map((chainId, index) => ({
      id: 100 + index,
      chainId,
      connectionType: 'DISABLED',
      customNodes: [],
    }));
};

export type IndexerOperationNode = {
  status: 'pending' | 'executed' | 'cancelled' | 'error';
  accountId: string;
  chainId: string;
  callHash: string;
  callData: string | null;
  depositor: string;
  blockCreated: number;
  indexCreated: number;
  /** Seconds, as the indexer reports it. */
  timestamp: number;
  events: {
    nodes: {
      accountId: string;
      status: 'approve' | 'reject';
      blockCreated: number;
      indexCreated: number;
      timestamp: number;
    }[];
  };
};

/** An operation the given multisig started and its depositor approved. */
export const indexerPendingOperation = (params: {
  multisigAccountId: string;
  depositor: string;
  callHash: string;
  callData: string;
  blockCreated: number;
}): IndexerOperationNode => {
  const timestamp = Math.floor(Date.now() / 1000) - 3600;

  return {
    status: 'pending',
    accountId: params.multisigAccountId,
    chainId: WESTEND_ASSET_HUB_ID,
    callHash: params.callHash,
    callData: params.callData,
    depositor: params.depositor,
    blockCreated: params.blockCreated,
    indexCreated: 1,
    timestamp,
    events: {
      nodes: [
        {
          accountId: params.depositor,
          status: 'approve',
          blockCreated: params.blockCreated,
          indexCreated: 1,
          timestamp,
        },
      ],
    },
  };
};

/**
 * Answers the accounts indexer locally: the multisig operations query gets the
 * given operations, every other query (account discovery, proxies) an empty
 * list for each of its top-level fields.
 */
export const routeAccountsIndexer = async (page: Page, operations: IndexerOperationNode[]): Promise<void> => {
  await page.route(`${INDEXER_ORIGIN}/**`, async (route) => {
    const body: unknown = route.request().postDataJSON();
    const query =
      typeof body === 'object' && body !== null && 'query' in body && typeof body.query === 'string' ? body.query : '';

    const data: Record<string, unknown> = {};
    if (/\bmultisigOperations\s*\(/.test(query)) {
      data.multisigOperations = { nodes: operations, totalCount: operations.length };
    } else {
      // Top-level selections: `name(` or `name {` right inside the operation body.
      const selection = query.slice(query.indexOf('{') + 1);
      for (const match of selection.matchAll(/^\s*(\w+)\s*[({]/gm)) {
        data[match[1]!] = { nodes: [], totalCount: 0 };
      }
    }

    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data }) });
  });
};

export const ADDRESS_BOOK_URL = 'https://mock-address-book.e2e';

/**
 * Answers a paired address-book backend locally so recipient verification is
 * active: the session is recovered (`GET /auth/me`), the contacts load and
 * there are no drafts or operation descriptions. Routes are scoped to the
 * backend host so the dev server's own module URLs are untouched.
 */
export const routeAddressBook = async (
  page: Page,
  params: { sessionAccountId: string; contacts: { name: string; accountId: string }[] },
): Promise<void> => {
  const contacts = params.contacts.map((contact, index) => ({ id: `r213-contact-${index}`, ...contact }));
  const session = {
    accountId: params.sessionAccountId,
    permissions: ['operation-draft:read', 'operation-draft:write', 'address-book:read', 'operation:read'],
  };

  await page.addInitScript(() => {
    window.localStorage.setItem('address-book-has-ever-connected', 'true');
  });

  await page.route(`${ADDRESS_BOOK_URL}/**`, (route) => {
    const path = new URL(route.request().url()).pathname;

    let body: unknown = {};
    if (path.startsWith('/auth/me')) body = session;
    else if (path.startsWith('/contacts')) body = { data: contacts, total: contacts.length };
    else if (path.startsWith('/draft-operations')) body = { data: [], total: 0 };
    else if (path.startsWith('/operations')) body = [];

    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
  });
};
