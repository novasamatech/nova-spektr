import { type Browser, type BrowserContext, type Page } from '@playwright/test';
import { step } from 'allure-js-commons';

import { LoginPageElements } from '../pages/_elements/LoginPageElements';
import { BaseLoginPage } from '../pages/loginPage/BaseLoginPage';

import { applyInitFlags } from './baseRegularFixture';
import { routeRpcWebsockets } from './blockWebsockets';
import { disabledConnections, fetchDevChains } from './devChains';
import { injectDataInDatabase } from './interactWithDatabase';
import { waitForDatabaseWrites } from './seedApp';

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

/**
 * What happens to the RPC websocket of an enabled chain:
 *
 * - `pass` — straight through;
 * - `silent-storage` — connected, but storage subscriptions (balances among them)
 *   are swallowed and never answered;
 * - `refuse` — every socket is closed, so the chain keeps trying to connect.
 */
export type SocketMode = 'pass' | 'silent-storage' | 'refuse';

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

/**
 * Opens a fresh browser context with one watch-only wallet, where only
 * `enabledChains` may connect: every other dev chain is disabled before the app
 * starts its networks and its websockets are closed. The enabled chains'
 * sockets follow their `SocketMode`, which `setSocketMode` changes for the next
 * socket.
 */
export async function openReleaseSession({
  browser,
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

  let swallowed = 0;

  // One handler for every websocket but the dev server's own (Vite HMR).
  await routeRpcWebsockets(page, (ws) => {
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
  });

  try {
    if (beforeStart) await beforeStart(page);

    await step(`Open a profile with ${enabledIds.size} enabled chain(s) and watch-only "${wallet.name}"`, async () => {
      const loginPage = new BaseLoginPage(page, new LoginPageElements());
      await loginPage.gotoOnboarding();
      await injectDataInDatabase(page, {
        database: 'spektr',
        table: 'connections',
        injectingData: await disabledConnections(enabledIds),
      });
      await waitForDatabaseWrites(page);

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
