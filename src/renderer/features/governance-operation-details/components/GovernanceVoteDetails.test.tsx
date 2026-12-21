import { render, screen } from '@testing-library/react';
import { type ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { type MultisigOperation } from '@/domains/network';

import { GovernanceVoteDetails } from './GovernanceVoteDetails';

const state = vi.hoisted(() => ({ vote: null as unknown, referendumId: null as string | null }));

const voteDetailRow = vi.hoisted(() => vi.fn(() => <span data-testid="vote-detail-row" />));

vi.mock('effector-react', () => ({
  useUnit: () => ({}),
}));

vi.mock('@/shared/i18n', () => ({
  useI18n: () => ({ t: (key: string) => key }),
}));

vi.mock('@/shared/ui', () => ({
  DetailRow: ({ label, children }: { label: string; children: ReactNode }) => (
    <div>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  ),
  FootnoteText: ({ children }: { children: ReactNode }) => <span>{children}</span>,
}));

vi.mock('@/entities/network', () => ({
  networkModel: { $chains: null },
}));

vi.mock('@/entities/operations', () => ({
  operationDetailsUtils: {
    getReferendumId: () => state.referendumId,
    getVote: () => state.vote,
  },
}));

vi.mock('@/widgets/vote-details', () => ({
  VoteDetailRow: voteDetailRow,
}));

const operation = { id: 'operation-id', chainId: '0x00' } as unknown as MultisigOperation;

describe('GovernanceVoteDetails', () => {
  afterEach(() => {
    state.vote = null;
    state.referendumId = null;
    voteDetailRow.mockClear();
  });

  it('shows the referendum and the votes row of a vote call', () => {
    const vote = { SplitAbstain: { aye: '999', nay: '0', abstain: '1' } };
    state.vote = vote;
    state.referendumId = '1500';

    render(<GovernanceVoteDetails operation={operation} />);

    expect(screen.getByText('#1500')).toBeInTheDocument();
    expect(screen.getByTestId('vote-detail-row')).toBeInTheDocument();
    expect(voteDetailRow).toHaveBeenCalledWith(expect.objectContaining({ vote }), undefined);
  });

  it('shows no votes row for a call without a vote', () => {
    render(<GovernanceVoteDetails operation={operation} />);

    expect(screen.queryByTestId('vote-detail-row')).not.toBeInTheDocument();
  });
});
