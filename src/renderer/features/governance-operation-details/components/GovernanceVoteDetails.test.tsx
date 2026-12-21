import { render, screen } from '@testing-library/react';
import { type ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { type MultisigOperation } from '@/domains/network';

import { GovernanceVoteDetails } from './GovernanceVoteDetails';

const voteState = vi.hoisted(() => ({ vote: null as unknown }));

vi.mock('effector-react', () => ({
  useUnit: () => ({}),
}));

vi.mock('react-i18next', () => ({
  Trans: ({ components }: { components: Record<string, ReactNode> }) => components.votes,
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

vi.mock('@/shared/ui-entities', () => ({
  AssetBalance: ({ value }: { value?: { toString: () => string } }) => <span>{value?.toString()}</span>,
}));

vi.mock('@/entities/governance', async () => {
  const { voteTransactionService } = await vi.importActual<{ voteTransactionService: unknown }>(
    '@/entities/governance/lib/voteTransactionService',
  );

  return { voteTransactionService };
});

// Loaded by the real voteTransactionService; the full module pulls in network models.
vi.mock('@/entities/transaction', () => ({
  isProxyTransaction: () => false,
}));

vi.mock('@/entities/network', () => ({
  networkModel: { $chains: null },
}));

vi.mock('@/entities/operations', () => ({
  operationDetailsUtils: {
    getReferendumId: () => null,
    getVote: () => voteState.vote,
  },
}));

const operation = { id: 'operation-id', chainId: '0x00' } as unknown as MultisigOperation;

const renderWithVote = (vote: unknown) => {
  voteState.vote = vote;
  render(<GovernanceVoteDetails operation={operation} />);
};

describe('GovernanceVoteDetails', () => {
  afterEach(() => {
    voteState.vote = null;
  });

  it('shows the decision and conviction-weighted votes of a standard vote', () => {
    renderWithVote({ Standard: { balance: '1,000', vote: { vote: 'Nay', conviction: 'Locked3x' } } });

    expect(screen.getByText('governance.referendum.nay')).toBeInTheDocument();
    expect(screen.getByText('3000')).toBeInTheDocument();
  });

  it('shows a split vote as split with aye + nay', () => {
    renderWithVote({ Split: { aye: '1,000', nay: '500' } });

    expect(screen.getByText('governance.referendum.split')).toBeInTheDocument();
    expect(screen.getByText('1500')).toBeInTheDocument();
  });

  it('shows a split-abstain vote as abstain with aye + nay + abstain', () => {
    renderWithVote({ SplitAbstain: { aye: '0', nay: '0', abstain: '4,000' } });

    expect(screen.getByText('governance.referendum.abstain')).toBeInTheDocument();
    expect(screen.getByText('4000')).toBeInTheDocument();
  });

  it('renders nothing for an unknown vote shape instead of throwing', () => {
    renderWithVote({ Other: {} });

    expect(screen.queryByText('operation.details.votes')).not.toBeInTheDocument();
  });
});
