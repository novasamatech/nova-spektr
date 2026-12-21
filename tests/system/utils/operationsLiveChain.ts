import { type Page } from '@playwright/test';
import { ApiPromise, WsProvider } from '@polkadot/api';
import { encodeAddress } from '@polkadot/util-crypto';

import { CHAIN_IDS } from './chainIds';

/**
 * Live-chain fixture for the confirmation cases: the app connects to Westend
 * Asset Hub only (every other dev chain is seeded as DISABLED, see
 * `disabledConnections`, and its websockets are closed), and the multisig
 * indexer is answered locally.
 *
 * Confirmation screens are reached through the real forms, whose balance rules
 * need funded accounts. Nothing is ever signed or submitted, so the fixture
 * uses the account ids of funded Westend Asset Hub accounts (read-only): a
 * local wallet account only needs an id with a balance for the form to pass its
 * checks. The multisig wallet row is given a funded account id as well; the app
 * takes a multisig's address and signatories from the stored row, so the
 * confirmation, the call it wraps and its duplicate check are the real ones.
 */

export const WESTEND_ASSET_HUB_NODE = 'wss://westend-asset-hub-rpc.polkadot.io';
export const WESTEND_ASSET_HUB_HOST = new URL(WESTEND_ASSET_HUB_NODE).host;
/** The node of the Westend relay chain, the parent of Westend Asset Hub. */
export const WESTEND_RELAY_HOST = new URL('wss://westend-rpc.polkadot.io').host;
export const WESTEND_ASSET_HUB_NAME = 'Westend Asset Hub (TESTNET)';
export const WESTEND_SS58_PREFIX = 42;
export const WND = 10n ** 12n;

/** Timeouts of the cases that run on live Westend Asset Hub. */
export const LIVE_TIMEOUT = {
  /**
   * A whole case: connect, sync metadata, fill a form, confirm (twice with a
   * control).
   */
  case: 400_000,
  /**
   * Data read from the chain after boot: operation rows, staking accounts, a
   * decoded heavy call.
   */
  chainData: 120_000,
  /** A form ready to continue: balances and fee loaded. */
  form: 90_000,
  /** A confirmation step and what it shows (alerts, Sign). */
  confirmation: 60_000,
  /** Sign enabled once the dialog's own checks are done. */
  signEnabled: 30_000,
} as const;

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

/**
 * An api of the test itself (not the app's), to build calls and read
 * preconditions.
 */
export const connectWestendAssetHub = async (): Promise<ApiPromise> => {
  return ApiPromise.create({ provider: new WsProvider(WESTEND_ASSET_HUB_NODE), noInitWarn: true });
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
    chainId: CHAIN_IDS.westendAssetHub,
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
 * list for each of its top-level fields. The array is read on every request, so
 * a case can empty it to take the operations away.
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
