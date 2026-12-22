import { render, screen } from '@testing-library/react';
import { type ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { type TransactionVote } from '@/entities/governance';

import { VoteDetailRow } from './VoteDetailRow';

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

// The real reader: the barrel itself starts network models.
vi.mock('@/entities/governance', async () => {
  const { voteTransactionService } = await vi.importActual<{ voteTransactionService: unknown }>(
    '@/entities/governance/lib/voteTransactionService',
  );

  return { voteTransactionService };
});

vi.mock('@/entities/transaction', () => ({
  isProxyTransaction: () => false,
}));

describe('VoteDetailRow', () => {
  const renderVotesRow = (vote: unknown) => {
    // Call data of any shape reaches the row; the reader decides what it can show.
    render(<VoteDetailRow vote={vote as TransactionVote} />);
  };

  // Matches the innermost element whose whole text is `text`, across the nested label/value spans.
  const byWholeText = (text: string) => (_: string, element: Element | null) =>
    element?.textContent === text && Array.from(element.children).every((child) => child.textContent !== text);

  it('shows the decision and conviction-weighted votes of a standard vote', () => {
    renderVotesRow({ Standard: { balance: '1,000', vote: { aye: true, conviction: 'Locked2x' } } });

    expect(screen.getByText('operation.details.votes')).toBeInTheDocument();
    expect(screen.getByText(byWholeText('governance.referendum.aye: 2000'))).toBeInTheDocument();
  });

  it('shows the votes of a standard vote without conviction', () => {
    renderVotesRow({ Standard: { balance: '1,000', vote: { aye: false, conviction: 'None' } } });

    expect(screen.getByText(byWholeText('governance.referendum.nay: 100'))).toBeInTheDocument();
  });

  it('shows a split vote with its aye and nay votes', () => {
    renderVotesRow({ Split: { aye: '1,000,000,000,000', nay: '500,000,000,000' } });

    expect(screen.getByText('governance.referendum.split')).toBeInTheDocument();
    expect(screen.getByText(byWholeText('governance.referendum.aye: 100000000000'))).toBeInTheDocument();
    expect(screen.getByText(byWholeText('governance.referendum.nay: 50000000000'))).toBeInTheDocument();
  });

  it('shows the aye part of a split-abstain vote instead of calling it an abstain', () => {
    renderVotesRow({ SplitAbstain: { aye: '999', nay: '0', abstain: '1' } });

    expect(screen.getByText('governance.referendum.split')).toBeInTheDocument();
    expect(screen.getByText(byWholeText('governance.referendum.aye: 99'))).toBeInTheDocument();
    expect(screen.getByText(byWholeText('governance.referendum.nay: 0'))).toBeInTheDocument();
    expect(screen.getByText(byWholeText('governance.referendum.abstain: 0'))).toBeInTheDocument();
    expect(screen.queryByText(byWholeText('governance.referendum.abstain: 100'))).not.toBeInTheDocument();
  });

  it('shows a pure split-abstain vote as abstain', () => {
    renderVotesRow({ SplitAbstain: { aye: '0', nay: '0', abstain: '4,000' } });

    expect(screen.getByText(byWholeText('governance.referendum.abstain: 400'))).toBeInTheDocument();
  });

  it('omits the votes row for an unknown vote shape instead of throwing', () => {
    renderVotesRow({ Other: { balance: '1,000' } });

    expect(screen.queryByText('operation.details.votes')).not.toBeInTheDocument();
  });
});
