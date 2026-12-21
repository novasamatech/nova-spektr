import { type BN } from '@polkadot/util';
import { Trans } from 'react-i18next';

import { type Asset } from '@/shared/core';
import { useI18n } from '@/shared/i18n';
import { DetailRow, FootnoteText } from '@/shared/ui';
import { AssetBalance } from '@/shared/ui-entities';
import { type TransactionVote, voteTransactionService } from '@/entities/governance';

type Props = {
  vote: TransactionVote;
  asset?: Asset;
};

/**
 * The "Number of votes" row of an operation: the decision with its votes. A
 * split vote lists the votes it puts in every direction, so whoever approves it
 * sees which way the balance goes. Renders nothing for a vote the app cannot
 * read.
 */
export const VoteDetailRow = ({ vote, asset }: Props) => {
  const { t } = useI18n();

  const summary = voteTransactionService.getVoteSummary(vote);
  if (!summary) return null;

  const renderVotes = (votes: BN) => (
    <Trans
      t={t}
      i18nKey="governance.addDelegation.votesValue"
      components={{
        votes: <AssetBalance value={votes} asset={asset} showSymbol={false} className="text-text-secondary" />,
      }}
    />
  );

  const decision = <span className="uppercase">{t(`governance.referendum.${summary.decision}`)}</span>;

  return (
    <DetailRow label={t('operation.details.votes')} wrapperClassName="items-start">
      {summary.decision === 'split' ? (
        <div className="flex flex-col items-end">
          <FootnoteText className="text-text-secondary">{decision}</FootnoteText>
          {summary.parts.map(({ direction, votes }) => (
            <FootnoteText key={direction} className="text-text-secondary">
              {t(`governance.referendum.${direction}`)}: {renderVotes(votes)}
            </FootnoteText>
          ))}
        </div>
      ) : (
        <FootnoteText className="text-text-secondary">
          {decision}: {renderVotes(summary.votes)}
        </FootnoteText>
      )}
    </DetailRow>
  );
};
