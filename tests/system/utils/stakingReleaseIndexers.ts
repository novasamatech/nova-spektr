import { type Page, type Request, type Route } from '@playwright/test';

/**
 * A stand-in for the SubQuery staking reward indexers of the dev chain list,
 * served through `page.route`, so a reward figure on screen is built from rows
 * the test chose.
 *
 * Every staking chain of the dev config is covered (Polkadot, Kusama and
 * Westend Asset Hub and their relay chains): the Rewards card asks every
 * staking network, so an indexer left to the real network would make the figure
 * depend on live data. Each indexer gets its own behaviour; it answers what the
 * app asks — period sums, paged payout records, era exposures — the way a
 * healthy indexer does, unless the behaviour says otherwise.
 */

const DOT_PLANCK = 10n ** 10n;
const DAY_SECONDS = 24 * 60 * 60;
/** Page size the app asks payout records in (`rewards/service.ts`). */
export const RECORD_PAGE_SIZE = 100;
/** Page limit of the payout record walk (`rewards/service.ts`). */
export const MAX_RECORD_PAGES = 100;

export const GENESIS = {
  polkadot: '0x91b171bb158e2d3848fa23a9f1c25182fb8e20313b2c1eb49219da7a70ce90c3',
  polkadotAssetHub: '0x68d56f15f85d3136970ec16946040bc1752654e906147f7e43e9d539d7c3de2f',
  kusama: '0xb0a8d493285c2df73290dfb7e61f870f17b41801197a149ca93654499ea3dafe',
  kusamaAssetHub: '0x48239ef607d7928874027a43a67689209727dfb3d3dc5e5b03a39bdc2eda771a',
  westend: '0xe143f23803ac50e8f6f8e62695d1ce9e4e1d68aa36c1cd2cfd15340213f3423e',
  westendAssetHub: '0x67f9723393ef76214df0118c34bbbd3dbebc8ed46a10973a8c969d48fe7598c9',
} as const;

/** The reward indexers of the dev chain list, by the chain each one indexes. */
export const INDEXERS = {
  polkadot: { host: 'subquery-history-polkadot-prod.novasama-tech.org', genesis: GENESIS.polkadot },
  polkadotAssetHub: { host: 'subquery-history-polkadot-ah-prod.novasama-tech.org', genesis: GENESIS.polkadotAssetHub },
  kusama: { host: 'subquery-history-kusama-prod.novasama-tech.org', genesis: GENESIS.kusama },
  kusamaAssetHub: { host: 'subquery-history-kusama-ah-prod.novasama-tech.org', genesis: GENESIS.kusamaAssetHub },
  westend: { host: 'subquery-history-westend-prod.novasama-tech.org', genesis: GENESIS.westend },
  westendAssetHub: { host: 'subquery-history-westend-ah-stg.novasama-tech.org', genesis: GENESIS.westendAssetHub },
} as const;

export type IndexerName = keyof typeof INDEXERS;

/** One payout the indexer holds for the queried account. */
export type MockPayout = {
  id: string;
  /** Whole DOT/KSM/WND. */
  amount: number;
  daysAgo: number;
  blockNumber: number;
};

/** How the payout record walk of an indexer goes wrong, if at all. */
export type RecordWalkFault =
  /** The page at this offset answers HTTP 500; the earlier pages are fine. */
  | { kind: 'fail-at-offset'; offset: number; totalCount: number }
  /** Pages after the first announce one row more than the first did. */
  | { kind: 'count-shift'; totalCount: number }
  /** More rows than the walk may page through; every page is served. */
  | { kind: 'page-limit' };

export type IndexerBehaviour = {
  /** Every request answers HTTP 500. */
  fail?: boolean;
  /** The chain the indexer says it indexes. Defaults to its real chain. */
  genesisHash?: string | null;
  /** Payout records of the queried account (the chart and the export). */
  payouts?: MockPayout[];
  recordFault?: RecordWalkFault;
  /** Sum over the card's window for the queried account, whole tokens. */
  periodSum?: number;
};

export type IndexerScenario = Partial<Record<IndexerName, IndexerBehaviour>>;

type GraphqlBody = { query?: string; variables?: Record<string, unknown> };

const INDEXER_NAMES: IndexerName[] = [
  'polkadot',
  'polkadotAssetHub',
  'kusama',
  'kusamaAssetHub',
  'westend',
  'westendAssetHub',
];

const HOSTS = new Map<string, IndexerName>(INDEXER_NAMES.map((name) => [INDEXERS[name].host, name]));

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;

const toPlanck = (amount: number): string => (BigInt(Math.round(amount * 1000)) * (DOT_PLANCK / 1000n)).toString();

const readBody = (request: Request): GraphqlBody => {
  let data: unknown;
  try {
    data = request.postDataJSON();
  } catch {
    return {};
  }
  if (!isRecord(data)) return {};

  return {
    query: typeof data['query'] === 'string' ? data['query'] : undefined,
    variables: isRecord(data['variables']) ? data['variables'] : undefined,
  };
};

const operationOf = (query: string): string => /query\s+(\w+)/.exec(query)?.[1] ?? 'unknown';

const firstAddress = (variables: Record<string, unknown> | undefined): string => {
  const addresses = variables?.['addresses'];
  if (Array.isArray(addresses) && typeof addresses[0] === 'string') return addresses[0];
  const address = variables?.['address'];

  return typeof address === 'string' ? address : '';
};

const numberVariable = (variables: Record<string, unknown> | undefined, name: string, fallback: number): number => {
  const value = variables?.[name];

  return typeof value === 'number' ? value : fallback;
};

const chainMetadata = (genesisHash: string | null) => ({
  genesisHash,
  startHeight: 1,
  lastProcessedHeight: 1_000_000,
  targetHeight: 1_000_000,
  lastProcessedTimestamp: Date.now(),
});

const recordNode = (address: string, payout: MockPayout, nowSeconds: number) => ({
  id: payout.id,
  address,
  amount: toPlanck(payout.amount),
  timestamp: String(nowSeconds - payout.daysAgo * DAY_SECONDS),
  blockNumber: String(payout.blockNumber),
  type: 'reward',
});

/** Filler rows of a fault walk: one DOT each, spread over the last few days. */
const fillerPayouts = (offset: number, count: number): MockPayout[] =>
  Array.from({ length: count }, (_, index) => ({
    id: `filler-${offset + index}`,
    amount: 1,
    daysAgo: 1 + ((offset + index) % 5),
    blockNumber: 5_000_000 + offset + index,
  }));

type Answer = { status: number; body: unknown };

const answerRecords = (behaviour: IndexerBehaviour, genesisHash: string | null, body: GraphqlBody): Answer => {
  const variables = body.variables;
  const offset = numberVariable(variables, 'offset', 0);
  const first = numberVariable(variables, 'first', RECORD_PAGE_SIZE);
  const address = firstAddress(variables);
  const nowSeconds = Math.floor(Date.now() / 1000);
  const fault = behaviour.recordFault;

  let totalCount: number;
  let page: MockPayout[];

  if (!fault) {
    const payouts = behaviour.payouts ?? [];
    totalCount = payouts.length;
    page = payouts.slice(offset, offset + first);
  } else if (fault.kind === 'fail-at-offset') {
    if (offset >= fault.offset) return { status: 500, body: { errors: [{ message: 'mock: page failed' }] } };
    totalCount = fault.totalCount;
    page = fillerPayouts(offset, Math.min(first, fault.totalCount - offset));
  } else if (fault.kind === 'count-shift') {
    totalCount = offset === 0 ? fault.totalCount : fault.totalCount + 1;
    page = fillerPayouts(offset, Math.min(first, fault.totalCount - offset));
  } else {
    totalCount = MAX_RECORD_PAGES * RECORD_PAGE_SIZE + 1;
    page = fillerPayouts(offset, first);
  }

  return {
    status: 200,
    body: {
      data: {
        _metadata: chainMetadata(genesisHash),
        accountRewards: { totalCount, nodes: page.map((payout) => recordNode(address, payout, nowSeconds)) },
      },
    },
  };
};

const answer = (behaviour: IndexerBehaviour, genesisHash: string | null, body: GraphqlBody): Answer | null => {
  const query = body.query ?? '';
  const operation = operationOf(query);

  switch (operation) {
    case 'RewardsForPeriod': {
      const sum = behaviour.periodSum ?? 0;
      const address = firstAddress(body.variables);

      return {
        status: 200,
        body: {
          data: {
            _metadata: chainMetadata(genesisHash),
            accountRewards: {
              groupedAggregates: sum > 0 ? [{ keys: [address], sum: { amount: toPlanck(sum) } }] : [],
            },
          },
        },
      };
    }
    case 'MonthlyRewards':
      return answerRecords(behaviour, genesisHash, body);
    case 'Rewards':
      return {
        status: 200,
        body: { data: { _metadata: chainMetadata(genesisHash), accumulatedRewards: { totalCount: 0, nodes: [] } } },
      };
    case 'NominatorEraValidators':
    case 'EraExposures':
      // Holds every era and no exposure of the account: an answer in full.
      return {
        status: 200,
        body: {
          data: {
            indexedFrom: { nodes: [{ era: 0 }] },
            indexedTo: { nodes: [{ era: 1_000_000 }] },
            _metadata: { genesisHash },
            eraValidatorInfos: { totalCount: 0, nodes: [] },
          },
        },
      };
    default:
      return null;
  }
};

export type IndexerMock = {
  /**
   * Replaces the behaviour of every indexer; unnamed ones answer in full with
   * no rows.
   */
  setScenario: (scenario: IndexerScenario) => void;
  /**
   * Operations asked per indexer since the last `setScenario`, e.g.
   * `polkadot:MonthlyRewards@100`.
   */
  requests: () => string[];
};

/**
 * Routes every reward indexer of the dev chain list to the mock. A query the
 * mock does not know is answered with HTTP 500 and recorded, so a new kind of
 * request shows up in `requests()` rather than reaching the real indexer.
 */
export async function mockRewardIndexers(page: Page, initial: IndexerScenario = {}): Promise<IndexerMock> {
  let scenario = initial;
  let log: string[] = [];

  await page.route(
    (url) => HOSTS.has(url.host),
    async (route: Route) => {
      const request = route.request();
      const name = HOSTS.get(new URL(request.url()).host);
      if (!name) return route.fallback();

      if (request.method() === 'OPTIONS') {
        return route.fulfill({
          status: 204,
          headers: {
            'access-control-allow-origin': '*',
            'access-control-allow-headers': '*',
            'access-control-allow-methods': 'POST, GET, OPTIONS',
          },
        });
      }

      const behaviour = scenario[name] ?? {};
      const body = readBody(request);
      const operation = operationOf(body.query ?? '');
      log.push(`${name}:${operation}@${numberVariable(body.variables, 'offset', 0)}`);

      const genesisHash = behaviour.genesisHash === undefined ? INDEXERS[name].genesis : behaviour.genesisHash;
      const result = behaviour.fail
        ? { status: 500, body: { errors: [{ message: 'mock: indexer down' }] } }
        : (answer(behaviour, genesisHash, body) ?? { status: 500, body: { errors: [{ message: 'mock: unknown' }] } });

      return route.fulfill({
        status: result.status,
        contentType: 'application/json',
        headers: { 'access-control-allow-origin': '*' },
        body: JSON.stringify(result.body),
      });
    },
  );

  return {
    setScenario: (next) => {
      scenario = next;
      log = [];
    },
    requests: () => [...log],
  };
}
