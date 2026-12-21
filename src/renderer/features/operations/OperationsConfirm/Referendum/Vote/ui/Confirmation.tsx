import { useGate, useStoreMap, useUnit } from 'effector-react';
import { type ReactNode } from 'react';
import { Trans } from 'react-i18next';

import { useI18n } from '@/shared/i18n';
import { nonNullable } from '@/shared/lib/utils';
import { Button, DetailRow, HeadlineText, Icon, LargeTitleText, Loader } from '@/shared/ui';
import { AssetBalance } from '@/shared/ui-entities';
import { Box } from '@/shared/ui-kit';
import { LockPeriodDiff, LockValueDiff, voteTransactionService, votingService } from '@/entities/governance';
import { SignButton } from '@/entities/operations';
import { walletModel } from '@/entities/wallet';
import { getLocksForAccount, lockPeriodsModel, locksPeriodsAggregate } from '@/features/governance';
import { locksAggregate } from '@/features/governance/aggregates/locks';
import { MultisigExistsAlert } from '@/features/operations/OperationsConfirm/common/MultisigExistsAlert';
import { FeeWithDataLoading } from '@/widgets/transaction-fee';
import { MultisigOperationDescriptionField } from '../../../common/MultisigOperationDescriptionField';
import { SigningPathConfirmSection } from '../../../common/SigningPathConfirmSection';
import { confirmModel } from '../model/confirm-model';

type Props = {
  id?: number;
  secondaryActionButton?: ReactNode;
  hideSignButton?: boolean;
  onGoBack?: () => void;
};

export const Confirmation = ({ id = 0, secondaryActionButton, hideSignButton, onGoBack }: Props) => {
  const { t } = useI18n();

  const trackLocks = useUnit(locksAggregate.$trackLocks);
  const wallets = useUnit(walletModel.$wallets);

  const confirm = useStoreMap({
    store: confirmModel.$confirmMap,
    keys: [id],
    fn: (value, [id]) => value?.[id] ?? null,
  });

  useGate(locksPeriodsAggregate.gates.flow, { chain: confirm?.meta.chain });
  useGate(locksAggregate.gates.flow, { chain: confirm?.meta.chain });

  const lockPeriods = useStoreMap({
    store: lockPeriodsModel.$lockPeriods,
    keys: [confirm?.meta.chain],
    fn: (locks, [chain]) => (chain ? (locks[chain.chainId] ?? null) : null),
  });

  const isMultisigExists = useUnit(confirmModel.$isMultisigExists);

  if (!confirm || !lockPeriods) {
    return (
      <Box width="440px" height="430px" verticalAlign="center" horizontalAlign="center">
        <Loader color="primary" />
      </Box>
    );
  }

  const { asset, existingVote, tx, coreTx, api, initiator } = confirm.meta;

  if (!voteTransactionService.isVoteTransaction(coreTx)) {
    return null;
  }

  const vote = voteTransactionService.getVote(coreTx);

  // The app builds this vote itself, so a vote it cannot read is a bug: say so instead of showing zero.
  const accountVote = voteTransactionService.toAccountVote(vote);
  if (!accountVote) {
    console.error('[referendum-vote] confirmation got a vote it cannot read', vote);
  }

  const decision = voteTransactionService.getDecision(vote);
  const conviction = accountVote ? votingService.getAccountVoteConviction(accountVote) : 'None';
  const amount = accountVote && votingService.calculateAccountVoteAmount(accountVote);
  const votingPower = accountVote && votingService.calculateAccountVotePower(accountVote);
  const unknownValue = t('governance.referendum.unknown');

  const initialConviction = existingVote ? votingService.getAccountVoteConviction(existingVote) : 'None';

  const locksForAddress = getLocksForAccount(initiator.accountId, trackLocks);

  return (
    <div className="flex flex-col items-center gap-4 px-5 py-4">
      <div className="mb-2 flex flex-col items-center gap-y-3">
        {existingVote ? (
          <Icon className="text-icon-default" name="revoteMst" size={60} />
        ) : (
          <Icon className="text-icon-default" name="voteMst" size={60} />
        )}

        <Box direction="column" horizontalAlign="center" gap={1}>
          <LargeTitleText as="p" className="font-manrope">
            {amount ? (
              <Trans
                t={t}
                i18nKey="general.actions.multiply"
                values={{ multiplier: votingService.getConvictionMultiplier(conviction) }}
                components={{
                  balance: <AssetBalance className="text-large-title" value={amount} asset={asset} />,
                }}
              />
            ) : (
              unknownValue
            )}
          </LargeTitleText>

          {votingPower && (
            <HeadlineText className="text-text-tertiary">
              <AssetBalance className="text-headline text-text-tertiary" value={votingPower} asset={asset} />
            </HeadlineText>
          )}
        </Box>
      </div>

      <MultisigExistsAlert active={isMultisigExists} />

      <SigningPathConfirmSection
        signingPath={confirm.meta.signingPath}
        chain={confirm.meta.chain}
        wallets={wallets}
        initiators={[confirm.meta.initiator]}
        signatory={confirm.meta.signatory}
        resultTx={confirm.meta.tx}
        coreTx={confirm.meta.coreTx}
      >
        <DetailRow label={t('governance.vote.field.decision')}>
          {decision ? t(`governance.referendum.${decision}`) : unknownValue}
        </DetailRow>
        <DetailRow label={t('governance.vote.field.governanceLock')} wrapperClassName="items-start">
          {amount ? <LockValueDiff from={locksForAddress} to={amount} asset={asset} /> : unknownValue}
        </DetailRow>
        <DetailRow wrapperClassName="items-start" label={t('governance.vote.field.lockingPeriod')}>
          <LockPeriodDiff from={initialConviction} to={conviction} lockPeriods={lockPeriods} />
        </DetailRow>
        <hr className="w-full border-filter-border pr-2" />
        <DetailRow label={t('governance.vote.field.networkFee')}>
          <FeeWithDataLoading api={api} asset={asset} transaction={tx} />
        </DetailRow>
      </SigningPathConfirmSection>

      <MultisigOperationDescriptionField />

      <div className="mt-3 flex w-full justify-between">
        {onGoBack && (
          <Button variant="text" onClick={onGoBack}>
            {t('operation.goBackButton')}
          </Button>
        )}

        <div className="flex gap-4">
          {secondaryActionButton}

          {!hideSignButton && !isMultisigExists && (
            <SignButton
              isDefault={nonNullable(secondaryActionButton)}
              type={confirm.wallets.signatory.type}
              onClick={confirmModel.startSigning}
            />
          )}
        </div>
      </div>
    </div>
  );
};
