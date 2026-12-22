import { CHAINS_CONFIG_URL } from '../BaseTestConfig';

/**
 * The chain list the dev server runs with (`CHAINS_FILE`, `chains_dev` by
 * default), read from the same remote config the app loads.
 */

export type DevChain = { chainId: string; name: string; nodes: { url: string }[] };

const FETCH_ATTEMPTS = 3;
const FETCH_TIMEOUT_MS = 20_000;

const isDevChain = (value: unknown): value is DevChain =>
  typeof value === 'object' &&
  value !== null &&
  'chainId' in value &&
  typeof value.chainId === 'string' &&
  'name' in value &&
  typeof value.name === 'string' &&
  'nodes' in value &&
  Array.isArray(value.nodes);

const requestDevChains = async (): Promise<DevChain[]> => {
  for (let attempt = 1; ; attempt += 1) {
    try {
      const response = await fetch(CHAINS_CONFIG_URL, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
      if (!response.ok) throw new Error(`Chain list ${CHAINS_CONFIG_URL} answered ${response.status}`);

      const body: unknown = await response.json();
      if (!Array.isArray(body)) throw new Error(`Chain list ${CHAINS_CONFIG_URL} is not a list`);

      return body.filter(isDevChain);
    } catch (error) {
      if (attempt >= FETCH_ATTEMPTS) throw error;
    }
  }
};

// The list is the same for every test of a worker: fetched once, again only after a failure.
let devChains: Promise<DevChain[]> | null = null;

export const fetchDevChains = (): Promise<DevChain[]> => {
  devChains ??= requestDevChains().catch((error: unknown) => {
    devChains = null;
    throw error;
  });

  return devChains;
};

/**
 * Rows of the `spektr` → `connections` table that turn every dev chain off
 * except `enabledChainIds`, so a fresh profile connects only the chains a test
 * needs. The app reads them when it starts its networks; the table assigns the
 * ids.
 */
export const disabledConnections = async (enabledChainIds: Iterable<string>) => {
  const enabled = new Set(enabledChainIds);
  const chains = await fetchDevChains();

  return chains
    .filter((chain) => !enabled.has(chain.chainId))
    .map((chain) => ({ chainId: chain.chainId, connectionType: 'DISABLED', customNodes: [] }));
};
