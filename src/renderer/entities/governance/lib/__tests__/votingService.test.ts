import { BN } from '@polkadot/util';
import { describe, expect, it } from 'vitest';

import { type AccountVote } from '@/shared/core';
import { votingService } from '../votingService';

const standard = (conviction: 'None' | 'Locked1x' | 'Locked4x'): AccountVote => ({
  type: 'Standard',
  balance: new BN(1000),
  vote: { aye: true, conviction },
});

const split: AccountVote = { type: 'Split', aye: new BN(1000), nay: new BN(500) };

const splitAbstain: AccountVote = { type: 'SplitAbstain', aye: new BN(1000), nay: new BN(500), abstain: new BN(250) };

describe('votingService vote weight', () => {
  it('counts a standard vote with its own conviction', () => {
    expect(votingService.getAccountVoteConviction(standard('Locked4x'))).toBe('Locked4x');
    expect(votingService.calculateAccountVotePower(standard('Locked4x')).toString()).toBe('4000');
    expect(votingService.calculateAccountVotePower(standard('Locked1x')).toString()).toBe('1000');
  });

  it('counts a standard vote without conviction at 0.1x', () => {
    expect(votingService.calculateVotingPower(new BN(1000), 'None').toString()).toBe('100');
    expect(votingService.calculateAccountVotePower(standard('None')).toString()).toBe('100');
  });

  // pallet-conviction-voting tallies every part of a split and a split-abstain vote with `Conviction::None`.
  it('counts both split shapes without conviction, like the chain', () => {
    expect(votingService.getAccountVoteConviction(split)).toBe('None');
    expect(votingService.getAccountVoteConviction(splitAbstain)).toBe('None');
    expect(votingService.calculateAccountVotePower(split).toString()).toBe('150');
    expect(votingService.calculateAccountVotePower(splitAbstain).toString()).toBe('175');
  });

  it('sums the committed balance of each shape', () => {
    expect(votingService.calculateAccountVoteAmount(standard('Locked4x')).toString()).toBe('1000');
    expect(votingService.calculateAccountVoteAmount(split).toString()).toBe('1500');
    expect(votingService.calculateAccountVoteAmount(splitAbstain).toString()).toBe('1750');
  });
});
