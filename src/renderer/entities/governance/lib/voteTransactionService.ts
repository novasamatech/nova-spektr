import { BN, BN_ZERO } from '@polkadot/util';

import { type Conviction, type Transaction, TransactionType } from '@/shared/core';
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

type VoteDecision = 'aye' | 'nay' | 'abstain' | 'split';

/**
 * Returns `null` for a vote of a shape the app does not know, so a reader can
 * skip it instead of throwing while it renders.
 */
const getDecision = (vote: TransactionVote): VoteDecision | null => {
  if (isStandardVote(vote)) {
    return vote.Standard.vote.vote === 'Aye' || vote.Standard.vote.aye ? 'aye' : 'nay';
  }
  if (isSplitVote(vote)) {
    return 'split';
  }
  if (isSplitAbstainVote(vote)) {
    return 'abstain';
  }

  return null;
};

// Decoded call data carries balances as strings with thousands separators.
const parseBalance = (value: unknown): BN | null => {
  const digits = typeof value === 'string' ? value.replaceAll(',', '') : '';

  return /^\d+$/.test(digits) ? new BN(digits) : null;
};

const sumBalances = (values: unknown[]): BN | null => {
  let total = BN_ZERO;

  for (const value of values) {
    const balance = parseBalance(value);
    if (!balance) return null;

    total = total.add(balance);
  }

  return total;
};

/**
 * Balance the vote commits, without conviction: the standard balance, aye + nay
 * of a split vote, aye + nay + abstain of a split-abstain vote.
 */
const getVoteAmount = (vote: TransactionVote): BN | null => {
  if (isStandardVote(vote)) {
    return parseBalance(vote.Standard.balance);
  }
  if (isSplitVote(vote)) {
    return sumBalances([vote.Split.aye, vote.Split.nay]);
  }
  if (isSplitAbstainVote(vote)) {
    return sumBalances([vote.SplitAbstain.aye, vote.SplitAbstain.nay, vote.SplitAbstain.abstain]);
  }

  return null;
};

const getVotes = (vote: TransactionVote): BN | null => {
  if (isStandardVote(vote)) {
    const balance = parseBalance(vote.Standard.balance);

    return balance && balance.mul(new BN(votingService.getConvictionMultiplier(vote.Standard.vote.conviction)));
  }

  // Split and split-abstain calls carry no conviction: their votes are the balance they commit.
  return getVoteAmount(vote);
};

export const voteTransactionService = {
  getDecision,
  getVotes,
  getVoteAmount,
  getVote,

  isVoteTransaction,
  isRemoveVoteTransaction,
  isStandardVote,
  isSplitVote,
  isSplitAbstainVote,
  createTransactionVote,
};
