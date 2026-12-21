import { type ApiPromise } from '@polkadot/api';
import { useStoreMap, useUnit } from 'effector-react';
import { useEffect, useMemo, useState } from 'react';
import { Trans } from 'react-i18next';

import {
  type Address,
  type Chain,
  type FlexibleMultisigAccount,
  type MultisigAccount,
  type Transaction,
  type Validator,
  type Wallet,
} from '@/shared/core';
import { useI18n } from '@/shared/i18n';
import { useToggle } from '@/shared/lib/hooks';
import { cnTw, keys, toAccountId } from '@/shared/lib/utils';
import { type AccountId } from '@/shared/polkadotjs-schemas';
import { CaptionText, DetailRow, FootnoteText, Icon } from '@/shared/ui';
import { AccountExplorers, AssetBalance, UnknownRecipientBadge, WalletIcon } from '@/shared/ui-entities';
import { Box, Skeleton } from '@/shared/ui-kit';
import { type AnyAccount, type MultisigOperation, identity } from '@/domains/network';
import { useActiveEra, useValidators } from '@/domains/staking';
import { ChainTitle } from '@/entities/chain';
import { TracksDetails, voteTransactionService } from '@/entities/governance';
import { networkModel } from '@/entities/network';
import { operationDetailsUtils } from '@/entities/operations';
import { SelectedValidatorsModal } from '@/entities/staking';
import {
  isAddProxyTransaction,
  isManageProxyTransaction,
  isProxyTransaction,
  isRemoveProxyTransaction,
  isRemovePureProxyTransaction,
  isTransferTransaction,
  isUndelegateTransaction,
  isXcmTransaction,
} from '@/entities/transaction';
import { walletModel } from '@/entities/wallet';
import { recipientVerificationModel } from '@/aggregates/recipient-verification';
import { NamedAccount, WalletName } from '@/widgets/NameResolver';

import { BatchCalls } from './BatchCalls';

type Props = {
  operation: MultisigOperation;
  account?: AnyAccount;
  multisigAccount?: MultisigAccount | FlexibleMultisigAccount | null;
  signatory?: AnyAccount;
  chain: Chain;
  api: ApiPromise;
};

export const Details = ({ api, operation, account, multisigAccount, chain, signatory }: Props) => {
  const { t } = useI18n();

  const wallets = useUnit(walletModel.$wallets);
  const chains = useUnit(networkModel.$chains);
  const resolveRecipientWarning = useUnit(recipientVerificationModel.$resolveWarning);

  const multisigWallet = multisigAccount ? wallets.find(w => w.id === multisigAccount.walletId) : undefined;

  const payee = operationDetailsUtils.getPayee(operation);
  const spawner = operationDetailsUtils.getSpawner(operation);
  const delegate = operationDetailsUtils.getDelegate(operation);
  const proxyType = operationDetailsUtils.getProxyType(operation);
  const destinationChain = operationDetailsUtils.getDestinationChain(operation);
  const destination = operationDetailsUtils.getDestination(operation, chains, destinationChain);
  const delegateAccountId = delegate ? toAccountId(delegate) : null;
  const spawnerAccountId = spawner ? toAccountId(spawner) : null;
  const destinationAccountId = operationDetailsUtils.getDestinationAccountId(operation) ?? null;
  const payeeAccountId = typeof payee === 'object' ? toAccountId(payee.Account) : null;
  const recipientWarning = resolveRecipientWarning(destinationAccountId);

  const delegationTarget = operationDetailsUtils.getDelegationTarget(operation);
  const delegationTracks = operationDetailsUtils.getDelegationTracks(operation);
  const delegationVotes = operationDetailsUtils.getDelegationVotes(operation);

  const [isUndelegationLoading, setIsUndelegationLoading] = useState(false);
  const [undelegationVotes, setUndelegationVotes] = useState<string>();
  const [undelegationTarget, setUndelegationTarget] = useState<AccountId>();

  const referendumId = operationDetailsUtils.getReferendumId(operation);
  const vote = operationDetailsUtils.getVote(operation);
  const voteDecision = vote ? voteTransactionService.getDecision(vote) : null;
  const voteValue = vote ? voteTransactionService.getVotes(vote) : null;

  const identities = useStoreMap({
    store: identity.$list,
    keys: [operation.chainId],
    fn: (value, [chainId]) => value[chainId] ?? {},
  });

  const signatoryWallet = wallets.find(w => w.id === signatory?.walletId);

  useEffect(() => {
    if (isUndelegateTransaction(transaction)) {
      setIsUndelegationLoading(true);
    }

    if (!api) return;

    operationDetailsUtils.getUndelegationData(api, operation).then(({ votes, target }) => {
      setUndelegationVotes(votes);
      setUndelegationTarget(target);
      setIsUndelegationLoading(false);
    });
  }, [api, operation]);

  const defaultAsset = chain?.assets?.[0];

  const { data: era } = useActiveEra({ chainId: operation.chainId, api });
  const { data: validatorsMap } = useValidators({ chainId: operation.chainId, api, era });

  const [isValidatorsOpen, toggleValidators] = useToggle();

  const allValidators = Object.values(validatorsMap);

  const transaction = operation.transaction;

  useEffect(() => {
    const accounts = keys(validatorsMap).map(toAccountId);

    if (accounts.length === 0) return;

    identity.request({ chainId: operation.chainId, accounts });
  }, [validatorsMap]);

  const startStakingValidators: Address[] =
    (transaction?.type === 'batchAll' &&
      transaction.args.transactions.find((tx: Transaction) => tx.type === 'nominate')?.args?.targets) ||
    [];

  const selectedValidators: Validator[] =
    allValidators.filter(v => (transaction?.args.targets || startStakingValidators).includes(v.accountId)) || [];

  const proxied = useMemo((): { wallet: Wallet; account: AnyAccount } | undefined => {
    if (!transaction || !isProxyTransaction(transaction)) {
      return undefined;
    }

    const proxiedAccountId = toAccountId(transaction.args.real);
    const { wallet, account } = wallets.reduce<{ wallet?: Wallet; account?: AnyAccount }>(
      (acc, wallet) => {
        if (acc.wallet) {
          return acc;
        }

        const account = wallet.accounts.find(account => account.accountId === proxiedAccountId);

        return { wallet, account };
      },
      { wallet: undefined, account: undefined },
    );

    if (!wallet || !account) {
      return undefined;
    }

    return { wallet, account };
  }, [operation, wallets]);

  const hasSender = isXcmTransaction(transaction) || isTransferTransaction(transaction);

  const isDividerVisible =
    (isXcmTransaction(transaction) && transaction?.args.destinationChain) ||
    isManageProxyTransaction(transaction) ||
    destination ||
    selectedValidators.length !== 0;

  return (
    <dl className="flex w-full flex-col gap-y-4">
      {proxied && (
        <>
          <DetailRow label={t('operation.details.senderProxiedWallet')}>
            <div className="flex max-w-none items-center gap-x-2">
              <WalletIcon type={proxied.wallet.type} size={16} />
              <FootnoteText>
                <WalletName wallet={proxied.wallet} />
              </FootnoteText>
            </div>
          </DetailRow>

          <DetailRow label={t('operation.details.senderAccount')} className="text-text-secondary">
            <NamedAccount chain={chain} accountId={proxied.account.accountId} variant="short" />
          </DetailRow>

          <hr className="border-filter-border" />
        </>
      )}

      {account && multisigWallet && (
        <DetailRow label={t('operation.details.multisigWallet')}>
          <Box direction="row" gap={2}>
            <WalletIcon type={multisigWallet.type} size={16} />
            <span>
              <WalletName wallet={multisigWallet} />
            </span>
            {chain && multisigAccount ? <AccountExplorers accountId={multisigAccount.accountId} chain={chain} /> : null}
          </Box>
        </DetailRow>
      )}

      {signatory && signatoryWallet && (
        <DetailRow label={t('operation.details.signerAccount')} className="text-text-secondary">
          <Box direction="row" gap={2}>
            <NamedAccount
              chain={chain}
              accountId={signatory.accountId}
              title={signatory.name}
              wallet={signatoryWallet}
              variant="short"
            />
          </Box>
        </DetailRow>
      )}

      {account && signatory && account.accountId !== signatory.accountId && (
        <DetailRow
          label={t(hasSender ? 'operation.details.sender' : 'operation.details.account')}
          className="text-text-secondary"
        >
          <NamedAccount chain={chain} accountId={account.accountId} variant="short" />
        </DetailRow>
      )}

      {Boolean(selectedValidators.length) && defaultAsset && (
        <>
          <DetailRow label={t('operation.details.validators')}>
            <button
              type="button"
              className={cnTw(
                '-mr-2 flex cursor-pointer items-center gap-x-1 rounded-sm px-2 py-[3px]',
                'hover:bg-action-background-hover hover:text-text-primary',
              )}
              onClick={toggleValidators}
            >
              <div className="rounded-[30px] bg-icon-accent px-1.5 py-px">
                <CaptionText className="text-white" align="center">
                  {selectedValidators.length}
                </CaptionText>
              </div>
              <Icon name="info" size={16} />
            </button>
          </DetailRow>
          <SelectedValidatorsModal
            isOpen={isValidatorsOpen}
            validators={selectedValidators}
            identities={identities}
            onClose={toggleValidators}
          />
        </>
      )}

      {isDividerVisible && <hr className="border-filter-border" />}

      {isAddProxyTransaction(transaction) && delegate && (
        <DetailRow label={t('operation.details.delegateTo')} className="text-text-secondary">
          {delegateAccountId && <NamedAccount chain={chain} accountId={delegateAccountId} variant="short" />}
        </DetailRow>
      )}

      {isRemoveProxyTransaction(transaction) && delegate && (
        <DetailRow label={t('operation.details.revokeFor')} className="text-text-secondary">
          {delegateAccountId && <NamedAccount chain={chain} accountId={delegateAccountId} variant="short" />}
        </DetailRow>
      )}

      {isRemovePureProxyTransaction(transaction) && proxyType && spawner && (
        <>
          <DetailRow label={t('operation.details.revokeAccessType')}>
            <FootnoteText className="text-text-secondary">{proxyType}</FootnoteText>
          </DetailRow>
          <DetailRow label={t('operation.details.revokeFor')} className="text-text-secondary">
            {spawnerAccountId && <NamedAccount chain={chain} accountId={spawnerAccountId} variant="short" />}
          </DetailRow>
        </>
      )}

      {isManageProxyTransaction(transaction) && proxyType && (
        <DetailRow label={t('operation.details.accessType')}>
          <FootnoteText className="text-text-secondary">{proxyType}</FootnoteText>
        </DetailRow>
      )}

      {isXcmTransaction(transaction) && destinationChain && (
        <DetailRow label={t('operation.details.toNetwork')}>
          <ChainTitle chainId={destinationChain} />
        </DetailRow>
      )}

      {destination && (
        <DetailRow
          label={
            <div className="flex items-center gap-x-2">
              <FootnoteText className="text-text-tertiary">{t('operation.details.recipient')}</FootnoteText>
              <UnknownRecipientBadge warning={recipientWarning} variant="address" />
            </div>
          }
          className="text-text-secondary"
        >
          {destinationAccountId && <NamedAccount chain={chain} accountId={destinationAccountId} variant="short" />}
        </DetailRow>
      )}

      {payee && (
        <DetailRow
          label={t('operation.details.payee')}
          className={cnTw('text-text-secondary', { 'pr-0': typeof payee === 'string' })}
        >
          {typeof payee === 'string'
            ? t('staking.confirmation.restakeRewards')
            : payeeAccountId && <NamedAccount chain={chain} accountId={payeeAccountId} variant="short" />}
        </DetailRow>
      )}

      {referendumId && (
        <DetailRow label={t('operation.details.referendum')}>
          <FootnoteText className="text-text-secondary">#{referendumId}</FootnoteText>
        </DetailRow>
      )}

      {voteDecision && voteValue && (
        <DetailRow label={t('operation.details.votes')}>
          <FootnoteText className="text-text-secondary">
            <>
              <span className="uppercase">{t(`governance.referendum.${voteDecision}`)}</span>:{' '}
              <Trans
                t={t}
                i18nKey="governance.addDelegation.votesValue"
                components={{
                  votes: (
                    <AssetBalance
                      value={voteValue}
                      asset={defaultAsset}
                      showSymbol={false}
                      className="text-text-secondary"
                    />
                  ),
                }}
              />
            </>
          </FootnoteText>
        </DetailRow>
      )}

      {isUndelegationLoading && (
        <>
          <DetailRow label={t('operation.details.delegationTarget')} className="text-text-secondary">
            <Skeleton width={40} height={6} />
          </DetailRow>

          <DetailRow label={t('operation.details.delegationVotes')}>
            <Skeleton width={20} height={5} />
          </DetailRow>
        </>
      )}

      {delegationTarget && (
        <DetailRow label={t('operation.details.delegationTarget')} className="text-text-secondary">
          <NamedAccount chain={chain} accountId={delegationTarget} variant="short" />
        </DetailRow>
      )}

      {!delegationTarget && undelegationTarget && (
        <DetailRow label={t('operation.details.delegationTarget')} className="text-text-secondary">
          <NamedAccount chain={chain} accountId={undelegationTarget} variant="short" />
        </DetailRow>
      )}

      {delegationVotes && (
        <DetailRow label={t('operation.details.delegationVotes')}>
          <FootnoteText>
            <AssetBalance
              className="text-text-secondary"
              value={delegationVotes}
              asset={defaultAsset}
              showSymbol={false}
            />
          </FootnoteText>
        </DetailRow>
      )}

      {!delegationVotes && undelegationVotes && (
        <DetailRow label={t('operation.details.delegationVotes')}>
          <FootnoteText>
            <AssetBalance
              className="text-text-secondary"
              value={undelegationVotes}
              asset={defaultAsset}
              showSymbol={false}
            />
          </FootnoteText>
        </DetailRow>
      )}

      {delegationTracks && (
        <DetailRow label={t('operation.details.delegationTracks')} className="text-text-secondary">
          <TracksDetails tracks={delegationTracks.map(Number)} />
        </DetailRow>
      )}

      <BatchCalls transaction={transaction} chain={chain} />

      <hr className="border-filter-border" />
    </dl>
  );
};
