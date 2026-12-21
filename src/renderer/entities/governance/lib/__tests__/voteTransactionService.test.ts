import { BN } from '@polkadot/util';
import { describe, expect, it } from 'vitest';

import { type TransactionVote } from '../../types/voteTransaction';
import { voteTransactionService } from '../voteTransactionService';

// Votes are stored the way the call-data decoder produces them: balances as strings with thousands separators.
const standardVote = (aye: boolean, conviction: string, balance = '1,000') =>
  ({ Standard: { balance, vote: { aye, conviction } } }) as unknown as TransactionVote;

const decodedStandardVote = (vote: 'Aye' | 'Nay') =>
  ({ Standard: { balance: '1,000', vote: { vote, conviction: 'Locked1x' } } }) as unknown as TransactionVote;

const splitVote = { Split: { aye: '1,000', nay: '500' } } as unknown as TransactionVote;

const splitAbstainVote = { SplitAbstain: { aye: '1,000', nay: '500', abstain: '250' } } as unknown as TransactionVote;

const unknownVote = { Other: { balance: '1,000' } } as unknown as TransactionVote;

describe('voteTransactionService vote readers', () => {
  describe('getDecision', () => {
    it('reads aye / nay of a standard vote, built or decoded', () => {
      expect(voteTransactionService.getDecision(standardVote(true, 'Locked1x'))).toBe('aye');
      expect(voteTransactionService.getDecision(standardVote(false, 'Locked1x'))).toBe('nay');
      expect(voteTransactionService.getDecision(decodedStandardVote('Aye'))).toBe('aye');
      expect(voteTransactionService.getDecision(decodedStandardVote('Nay'))).toBe('nay');
    });

    it('reads a split vote as split, not abstain', () => {
      expect(voteTransactionService.getDecision(splitVote)).toBe('split');
    });

    it('reads a split-abstain vote as abstain', () => {
      expect(voteTransactionService.getDecision(splitAbstainVote)).toBe('abstain');
    });

    it('returns null for an unknown vote shape', () => {
      expect(voteTransactionService.getDecision(unknownVote)).toBeNull();
    });
  });

  describe('getVoteAmount', () => {
    it('returns the standard balance without conviction', () => {
      expect(voteTransactionService.getVoteAmount(standardVote(true, 'Locked3x'))?.toString()).toBe('1000');
    });

    it('returns aye + nay of a split vote', () => {
      expect(voteTransactionService.getVoteAmount(splitVote)?.toString()).toBe('1500');
    });

    it('returns aye + nay + abstain of a split-abstain vote', () => {
      expect(voteTransactionService.getVoteAmount(splitAbstainVote)?.toString()).toBe('1750');
    });

    it('returns null for an unknown or malformed vote', () => {
      expect(voteTransactionService.getVoteAmount(unknownVote)).toBeNull();
      expect(
        voteTransactionService.getVoteAmount({ Split: { aye: 'abc', nay: '1' } } as unknown as TransactionVote),
      ).toBeNull();
      expect(voteTransactionService.getVoteAmount({ SplitAbstain: {} } as unknown as TransactionVote)).toBeNull();
    });
  });

  describe('getVotes', () => {
    it('weights a standard vote by its conviction', () => {
      expect(voteTransactionService.getVotes(standardVote(true, 'Locked1x'))?.toString()).toBe('1000');
      expect(voteTransactionService.getVotes(standardVote(false, 'Locked3x'))?.toString()).toBe('3000');
    });

    it('returns the committed balance of a split vote', () => {
      expect(voteTransactionService.getVotes(splitVote)?.toString()).toBe('1500');
    });

    it('returns the committed balance of a split-abstain vote', () => {
      expect(voteTransactionService.getVotes(splitAbstainVote)?.toString()).toBe('1750');
    });

    it('keeps the abstained balance of an abstain vote the app builds', () => {
      const abstain = voteTransactionService.createTransactionVote('abstain', new BN(4000), 'None');

      expect(voteTransactionService.getDecision(abstain)).toBe('abstain');
      expect(voteTransactionService.getVotes(abstain)?.toString()).toBe('4000');
    });

    it('returns null for an unknown or malformed vote instead of throwing', () => {
      expect(voteTransactionService.getVotes(unknownVote)).toBeNull();
      expect(voteTransactionService.getVotes(standardVote(true, 'Locked1x', 'not a number'))).toBeNull();
    });
  });
});
