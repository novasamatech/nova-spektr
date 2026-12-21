import { useUnit } from 'effector-react';

import { useI18n } from '@/shared/i18n';
import { DetailRow, FootnoteText } from '@/shared/ui';
import { type MultisigOperation } from '@/domains/network';
import { networkModel } from '@/entities/network';
import { operationDetailsUtils } from '@/entities/operations';
import { VoteDetailRow } from '@/widgets/vote-details';

type Props = { operation: MultisigOperation };

export const GovernanceVoteDetails = ({ operation }: Props) => {
  const { t } = useI18n();

  const chains = useUnit(networkModel.$chains);
  const chain = chains[operation.chainId];
  const defaultAsset = chain?.assets[0];

  const result = [];

  const referendumId = operationDetailsUtils.getReferendumId(operation);
  const vote = operationDetailsUtils.getVote(operation);

  if (referendumId) {
    result.push(
      <DetailRow key="referendum" label={t('operation.details.referendum')} className="text-text-secondary">
        <FootnoteText className="text-text-secondary">#{referendumId}</FootnoteText>
      </DetailRow>,
    );
  }

  if (vote) {
    result.push(<VoteDetailRow key="votes" vote={vote} asset={defaultAsset} />);
  }

  return <>{result.map((e) => e)}</>;
};
