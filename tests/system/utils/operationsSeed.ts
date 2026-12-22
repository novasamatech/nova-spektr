/**
 * Multisig operations in the shape the app caches them (`spektr-cache` →
 * `EFFECTOR_CACHE_KEYS.multisigOperations`), served verbatim while no chain has
 * been read live (every RPC websocket closed).
 */

export type CachedOperation = Record<string, unknown> & { id: string };

/** A pending multisig operation with the depositor's approval. */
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
