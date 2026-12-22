import { BN, BN_ZERO } from '@polkadot/util';

import { type AccountVote, type Conviction, type Transaction, TransactionType } from '@/shared/core';
import { toSerializable } from '@/shared/lib/utils';
import { isProxyTransaction } from '@/entities/transaction';
import {
  type TransactionSplitAbstainVote,
  type TransactionSplitVote,
  type TransactionStandardVote,
  type TransactionVote,
} from '../types/voteTransaction';

import { votingService } from './votingService';

const getVote = (tx: Transaction): TransactionVote => {
  const coreTx = getCoreTx(tx);

  return coreTx?.args.vote;
};

const getCoreTx = (tx: Transaction): Transaction => {
  if (isProxyTransaction(tx)) {
    return tx.args.transaction;
  }

  return tx;
};

const hasVoteKey = (vote: unknown, key: string): boolean => {
  return typeof vote === 'object' && vote !== null && key in vote;
};

const isStandardVote = (vote: unknown): vote is TransactionStandardVote => {
  return hasVoteKey(vote, 'Standard');
};

const isSplitVote = (vote: unknown): vote is TransactionSplitVote => {
  return hasVoteKey(vote, 'Split');
};

const isSplitAbstainVote = (vote: unknown): vote is TransactionSplitAbstainVote => {
  return hasVoteKey(vote, 'SplitAbstain');
};

const isVoteTransaction = (t: Transaction): boolean => {
  const coreTx = getCoreTx(t);

  return coreTx.type === TransactionType.VOTE;
};

const isRemoveVoteTransaction = (t: Transaction): boolean => {
  if (t.type === TransactionType.BATCH_ALL) {
    return t.args.transactions?.some(isRemoveVoteTransaction);
  }

  const coreTx = getCoreTx(t);

  return coreTx.type === TransactionType.REMOVE_VOTE;
};

const createTransactionVote = (
  decision: 'aye' | 'nay' | 'abstain',
  amount: BN,
  conviction: Conviction,
): TransactionVote => {
  if (decision === 'abstain') {
    return toSerializable({
      SplitAbstain: {
        type: 'SplitAbstain',
        abstain: amount,
        aye: BN_ZERO,
        nay: BN_ZERO,
      },
    });
  }

  return toSerializable({
    Standard: {
      type: 'Standard',
      balance: amount,
      vote: {
        conviction: conviction,
        aye: decision === 'aye',
      },
    },
  });
};

type VoteDirection = 'aye' | 'nay' | 'abstain';

type VotePart = {
  direction: VoteDirection;
  votes: BN;
};

type VoteSummary = {
  /** `split` when the vote puts balance in more than one direction. */
  decision: VoteDirection | 'split';
  /** Total votes, weighted by the vote's conviction. */
  votes: BN;
  /**
   * Votes per direction: one part for a standard or pure abstain vote, every
   * direction of a split vote.
   */
  parts: VotePart[];
};

// Decoded call data carries balances as strings with thousands separators.
const parseBalance = (value: unknown): BN | null => {
  const digits = typeof value === 'string' ? value.replaceAll(',', '') : '';

  return /^\d+$/.test(digits) ? new BN(digits) : null;
};

const isConviction = (value: unknown): value is Conviction => {
  return votingService.getConvictionList().some((conviction) => conviction === value);
};

/**
 * Reads a vote of a transaction into the on-chain vote shape. Returns `null`
 * for a shape the app does not know or a value it cannot parse, so a reader can
 * skip the vote instead of throwing while it renders.
 */
const toAccountVote = (vote: TransactionVote): AccountVote | null => {
  if (isStandardVote(vote)) {
    const balance = parseBalance(vote.Standard.balance);
    const conviction = vote.Standard.vote?.conviction;
    if (!balance || !isConviction(conviction)) return null;

    const aye = vote.Standard.vote.vote === 'Aye' || vote.Standard.vote.aye === true;

    return { type: 'Standard', balance, vote: { aye, conviction } };
  }

  if (isSplitVote(vote)) {
    const aye = parseBalance(vote.Split.aye);
    const nay = parseBalance(vote.Split.nay);
    if (!aye || !nay) return null;

    return { type: 'Split', aye, nay };
  }

  if (isSplitAbstainVote(vote)) {
    const aye = parseBalance(vote.SplitAbstain.aye);
    const nay = parseBalance(vote.SplitAbstain.nay);
    const abstain = parseBalance(vote.SplitAbstain.abstain);
    if (!aye || !nay || !abstain) return null;

    return { type: 'SplitAbstain', aye, nay, abstain };
  }

  return null;
};

const getVoteBalances = (vote: AccountVote): { direction: VoteDirection; balance: BN }[] => {
  if (votingService.isStandardVote(vote)) {
    return [{ direction: vote.vote.aye ? 'aye' : 'nay', balance: vote.balance }];
  }

  const aye = { direction: 'aye', balance: vote.aye } as const;
  const nay = { direction: 'nay', balance: vote.nay } as const;

  if (votingService.isSplitVote(vote)) {
    return [aye, nay];
  }

  const abstain = { direction: 'abstain', balance: vote.abstain } as const;

  // A split-abstain vote with nothing for aye or nay is a plain abstain.
  return vote.aye.isZero() && vote.nay.isZero() ? [abstain] : [aye, nay, abstain];
};

/**
 * What a vote does, for the screens that show it before it is signed: its
 * decision, its total votes and the votes it puts in each direction. Votes are
 * weighted by the conviction `votingService` assigns to the vote's shape (the
 * same rule the voter lists use). Returns `null` for a vote the app cannot
 * read.
 */
const getVoteSummary = (vote: TransactionVote): VoteSummary | null => {
  const accountVote = toAccountVote(vote);
  if (!accountVote) return null;

  const conviction = votingService.getAccountVoteConviction(accountVote);
  const parts = getVoteBalances(accountVote).map(({ direction, balance }) => ({
    direction,
    votes: votingService.calculateVotingPower(balance, conviction),
  }));
  const [firstPart, ...otherParts] = parts;

  return {
    decision: firstPart && otherParts.length === 0 ? firstPart.direction : 'split',
    votes: votingService.calculateAccountVotePower(accountVote),
    parts,
  };
};

const getDecision = (vote: TransactionVote): VoteSummary['decision'] | null => {
  return getVoteSummary(vote)?.decision ?? null;
};

/**
 * Balance the vote commits, without conviction: the standard balance, aye + nay
 * of a split vote, aye + nay + abstain of a split-abstain vote. `null` for a
 * vote the app cannot read.
 */
const getVoteAmount = (vote: TransactionVote): BN | null => {
  const accountVote = toAccountVote(vote);

  return accountVote && votingService.calculateAccountVoteAmount(accountVote);
};

export const voteTransactionService = {
  getDecision,
  getVoteSummary,
  getVoteAmount,
  toAccountVote,
  getVote,

  isVoteTransaction,
  isRemoveVoteTransaction,
  isStandardVote,
  isSplitVote,
  isSplitAbstainVote,
  createTransactionVote,
};
