import { BN } from '@polkadot/util';
import { describe, expect, it } from 'vitest';

import { type TransactionVote } from '../../types/voteTransaction';
import { voteTransactionService } from '../voteTransactionService';

// Votes are stored the way the call-data decoder produces them: balances as strings with thousands separators.
const standardVote = (aye: boolean, conviction: string, balance = '1,000') =>
  ({ Standard: { balance, vote: { aye, conviction } } }) as unknown as TransactionVote;

const decodedStandardVote = (vote: 'Aye' | 'Nay') =>
  ({ Standard: { balance: '1,000', vote: { vote, conviction: 'Locked1x' } } }) as unknown as TransactionVote;

const splitVote = (aye: string, nay: string) => ({ Split: { aye, nay } }) as unknown as TransactionVote;

const splitAbstainVote = (aye: string, nay: string, abstain: string) =>
  ({ SplitAbstain: { aye, nay, abstain } }) as unknown as TransactionVote;

const unknownVote = { Other: { balance: '1,000' } } as unknown as TransactionVote;

const readSummary = (vote: TransactionVote) => {
  const summary = voteTransactionService.getVoteSummary(vote);

  return (
    summary && {
      decision: summary.decision,
      votes: summary.votes.toString(),
      parts: summary.parts.map(({ direction, votes }) => [direction, votes.toString()]),
    }
  );
};

describe('voteTransactionService vote readers', () => {
  describe('getVoteSummary', () => {
    it('weights a standard vote by its conviction', () => {
      expect(readSummary(standardVote(true, 'Locked1x'))).toEqual({
        decision: 'aye',
        votes: '1000',
        parts: [['aye', '1000']],
      });
      expect(readSummary(standardVote(false, 'Locked3x'))).toEqual({
        decision: 'nay',
        votes: '3000',
        parts: [['nay', '3000']],
      });
    });

    it('counts a standard vote without conviction at 0.1x', () => {
      expect(readSummary(standardVote(true, 'None'))?.votes).toBe('100');
    });

    it('reads the direction of a decoded standard vote', () => {
      expect(readSummary(decodedStandardVote('Aye'))?.decision).toBe('aye');
      expect(readSummary(decodedStandardVote('Nay'))?.decision).toBe('nay');
    });

    it('shows every direction of a split vote at 0.1x', () => {
      expect(readSummary(splitVote('1,000', '500'))).toEqual({
        decision: 'split',
        votes: '150',
        parts: [
          ['aye', '100'],
          ['nay', '50'],
        ],
      });
    });

    it('reads a split-abstain vote with nothing for aye or nay as abstain', () => {
      expect(readSummary(splitAbstainVote('0', '0', '4,000'))).toEqual({
        decision: 'abstain',
        votes: '400',
        parts: [['abstain', '400']],
      });
    });

    it('shows the aye part of a split-abstain vote that mostly votes aye', () => {
      expect(readSummary(splitAbstainVote('9,990', '0', '10'))).toEqual({
        decision: 'split',
        votes: '1000',
        parts: [
          ['aye', '999'],
          ['nay', '0'],
          ['abstain', '1'],
        ],
      });
    });

    it('keeps the abstain vote the app builds', () => {
      const abstain = voteTransactionService.createTransactionVote('abstain', new BN(4000), 'None');

      expect(readSummary(abstain)?.decision).toBe('abstain');
      expect(readSummary(abstain)?.votes).toBe('400');
    });

    it('returns null for an unknown or malformed vote instead of throwing', () => {
      expect(readSummary(unknownVote)).toBeNull();
      expect(readSummary(standardVote(true, 'Locked1x', 'not a number'))).toBeNull();
      expect(readSummary(standardVote(true, 'Locked9x'))).toBeNull();
      expect(readSummary(splitVote('abc', '1'))).toBeNull();
      expect(readSummary({ SplitAbstain: {} } as unknown as TransactionVote)).toBeNull();
    });
  });

  describe('getDecision', () => {
    it('follows the summary decision', () => {
      expect(voteTransactionService.getDecision(standardVote(true, 'Locked1x'))).toBe('aye');
      expect(voteTransactionService.getDecision(splitVote('1', '1'))).toBe('split');
      expect(voteTransactionService.getDecision(splitAbstainVote('0', '0', '1'))).toBe('abstain');
      expect(voteTransactionService.getDecision(splitAbstainVote('1', '0', '1'))).toBe('split');
      expect(voteTransactionService.getDecision(unknownVote)).toBeNull();
    });
  });

  describe('getVoteAmount', () => {
    it('returns the committed balance without conviction', () => {
      expect(voteTransactionService.getVoteAmount(standardVote(true, 'Locked3x'))?.toString()).toBe('1000');
      expect(voteTransactionService.getVoteAmount(splitVote('1,000', '500'))?.toString()).toBe('1500');
      expect(voteTransactionService.getVoteAmount(splitAbstainVote('1,000', '500', '250'))?.toString()).toBe('1750');
    });

    it('returns null for an unknown or malformed vote', () => {
      expect(voteTransactionService.getVoteAmount(unknownVote)).toBeNull();
      expect(voteTransactionService.getVoteAmount(splitVote('abc', '1'))).toBeNull();
    });
  });
});
