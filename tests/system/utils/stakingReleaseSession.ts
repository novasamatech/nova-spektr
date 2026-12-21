import { type Browser, type BrowserContext, type Page } from '@playwright/test';
import { step } from 'allure-js-commons';

import { CHAINS_CONFIG_URL } from '../BaseTestConfig';
import { LoginPageElements } from '../pages/_elements/LoginPageElements';
import { BaseLoginPage } from '../pages/loginPage/BaseLoginPage';

import { applyInitFlags } from './baseRegularFixture';

/**
 * A browser session for the release checks of the staking and dashboard area:
 * one watch-only wallet in a fresh profile where only the chosen chains may
 * connect.
 *
 * Every other chain of the dev list gets a `DISABLED` connection row before the
 * app starts its networks, so it is neither connected nor retried, and its RPC
 * websockets are closed besides. The chains that stay enabled can be passed
 * through untouched, or through a proxy that swallows their storage
 * subscriptions — a node that is connected but never answers for balances.
 */

export const CHAIN_IDS = {
  polkadot: '0x91b171bb158e2d3848fa23a9f1c25182fb8e20313b2c1eb49219da7a70ce90c3',
  polkadotAssetHub: '0x68d56f15f85d3136970ec16946040bc1752654e906147f7e43e9d539d7c3de2f',
} as const;

/**
 * What happens to the RPC websocket of an enabled chain:
 *
 * - `pass` — straight through;
 * - `silent-storage` — connected, but storage subscriptions (balances among them)
 *   are swallowed and never answered;
 * - `refuse` — every socket is closed, so the chain keeps trying to connect.
 */
export type SocketMode = 'pass' | 'silent-storage' | 'refuse';

type ConfigChain = { chainId: string; name: string; nodes: { url: string }[] };

export type ReleaseSession = {
  context: BrowserContext;
  page: Page;
  /** Storage subscriptions the `silent-storage` proxy has swallowed so far. */
  swallowedStorageRequests: () => number;
  /** Changes what happens to the next websockets of an enabled chain. */
  setSocketMode: (chainId: string, mode: SocketMode) => void;
  close: () => Promise<void>;
};

type SessionOptions = {
  browser: Browser;
  baseURL: string;
  wallet: { name: string; address: string };
  /** Chains left enabled, with what happens to their websockets. */
  enabledChains: Record<string, SocketMode>;
  /** Runs on the page before the app is first loaded, e.g. HTTP mocks. */
  beforeStart?: (page: Page) => Promise<void>;
};

// Balances are read through `query.*.multi(keys, callback)` — a storage subscription.
const STORAGE_METHODS = new Set(['state_subscribeStorage']);

const isStorageRequest = (message: string | Buffer): boolean => {
  if (typeof message !== 'string') return false;

  let parsed: unknown;
  try {
    parsed = JSON.parse(message);
  } catch {
    return false;
  }
  const calls: unknown[] = Array.isArray(parsed) ? parsed : [parsed];

  return calls.some(
    (call) => typeof call === 'object' && call !== null && 'method' in call && STORAGE_METHODS.has(String(call.method)),
  );
};

const isConfigChain = (value: unknown): value is ConfigChain =>
  typeof value === 'object' &&
  value !== null &&
  'chainId' in value &&
  typeof value.chainId === 'string' &&
  'nodes' in value &&
  Array.isArray(value.nodes);

export async function fetchDevChains(): Promise<ConfigChain[]> {
  const response = await fetch(CHAINS_CONFIG_URL);
  if (!response.ok) throw new Error(`Chain list ${CHAINS_CONFIG_URL} answered ${response.status}`);

  const body: unknown = await response.json();
  if (!Array.isArray(body)) throw new Error(`Chain list ${CHAINS_CONFIG_URL} is not a list`);

  return body.filter(isConfigChain);
}

/** Writes a `DISABLED` connection for every chain that is not left enabled. */
async function disableOtherChains(page: Page, chains: ConfigChain[], enabled: Set<string>): Promise<void> {
  const disabled = chains.map((chain) => chain.chainId).filter((chainId) => !enabled.has(chainId));

  await page.evaluate(async (chainIds: string[]) => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('spektr');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });

    await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction('connections', 'readwrite');
      const store = transaction.objectStore('connections');
      for (const chainId of chainIds) {
        store.put({ chainId, connectionType: 'DISABLED', customNodes: [] });
      }
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error);
    });

    db.close();
  }, disabled);
}

export async function openReleaseSession({
  browser,
  baseURL,
  wallet,
  enabledChains,
  beforeStart,
}: SessionOptions): Promise<ReleaseSession> {
  const chains = await fetchDevChains();
  const enabledIds = new Set(Object.keys(enabledChains));

  const modeByChain = new Map<string, SocketMode>(Object.entries(enabledChains));
  const chainByHost = new Map<string, string>();
  for (const chain of chains) {
    if (!modeByChain.has(chain.chainId)) continue;
    for (const node of chain.nodes) {
      chainByHost.set(new URL(node.url).host, chain.chainId);
    }
  }

  const context = await browser.newContext({ ignoreHTTPSErrors: true, permissions: ['camera'] });
  await applyInitFlags(context);
  const page = await context.newPage();

  const devHost = new URL(baseURL).host;
  let swallowed = 0;

  // One handler for every websocket but the dev server's own (Vite HMR).
  await page.routeWebSocket(
    (url) => url.host !== devHost,
    (ws) => {
      const chainId = chainByHost.get(new URL(ws.url()).host);
      const mode = chainId ? modeByChain.get(chainId) : undefined;
      if (!mode || mode === 'refuse') {
        ws.close();

        return;
      }

      const server = ws.connectToServer();
      if (mode === 'pass') return;

      ws.onMessage((message) => {
        if (isStorageRequest(message)) {
          swallowed += 1;

          return;
        }
        server.send(message);
      });
    },
  );

  try {
    if (beforeStart) await beforeStart(page);

    await step(`Open a profile with ${enabledIds.size} enabled chain(s) and watch-only "${wallet.name}"`, async () => {
      const loginPage = new BaseLoginPage(page, new LoginPageElements());
      await loginPage.gotoOnboarding();
      await disableOtherChains(page, chains, enabledIds);

      // The networks start from the stored connections on the next load.
      await page.reload();
      await loginPage.gotoOnboarding();
      const watchOnlyPage = await loginPage.clickWatchOnlyButton();
      await watchOnlyPage.createWatchOnlyAccount(wallet.name, wallet.address);
    });
  } catch (error) {
    await context.close();
    throw error;
  }

  return {
    context,
    page,
    swallowedStorageRequests: () => swallowed,
    setSocketMode: (chainId, mode) => modeByChain.set(chainId, mode),
    close: () => context.close(),
  };
}
