import { act, render, renderHook, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { type Store, createEvent } from 'effector';
import { useUnit } from 'effector-react';
import { MemoryRouter } from 'react-router-dom';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { type BackendContact, type Chain, type Wallet, AccountNameType, WalletType } from '@/shared/core';
import { I18Provider } from '@/shared/i18n';
import { toAddress } from '@/shared/lib/utils';
import { createAccountId, createVaultChainAccount, dotAsset, polkadotAssetHubChain } from '@/shared/mocks';
import { ThemeProvider } from '@/shared/ui-kit';
import { type AnyAccount, accountService, accounts } from '@/domains/network';
import { contactModel } from '@/entities/contact';
import { walletModel } from '@/entities/wallet';
import { formModel } from '../../model/form-model';
import { formModelShards } from '../../model/form-model-shards';
import { BondForm } from '../BondForm';
import { BondFormShards } from '../BondFormShards';

const chain: Chain = { ...polkadotAssetHubChain, assets: [dotAsset] };
const displayed = (accountId: AnyAccount['accountId']) => toAddress(accountId, { prefix: chain.addressPrefix });

const wallet: Wallet = { id: 1, name: 'Cold storage', type: WalletType.POLKADOT_VAULT, accounts: [] };

const createKey = (name: string) =>
  createVaultChainAccount(name, { walletId: wallet.id, chainId: chain.chainId, derivationPath: `//${name}`, name });

const treasury = createKey('stored-key-name');
const other = createKey('other-key');

// The address book renames the key, so the row shows a name that is stored nowhere on the account.
const treasuryContact: BackendContact = {
  id: 'treasury',
  accountId: treasury.accountId,
  name: 'Treasury payouts',
  address: toAddress(treasury.accountId),
  source: 'backend',
  chainId: null,
  chainName: null,
  derivationPath: null,
  ownerAccountId: null,
  signatories: null,
  threshold: null,
  fields: [],
};

// Name hooks start their requests unscoped, as in the app, so the global stores are driven instead of a fork.
const accountsSet = createEvent<AnyAccount[]>();
accounts.__test.$list.on(accountsSet, (_, list) => list);
const walletsSet = createEvent<Wallet[]>();
walletModel.__test.$rawWallets.on(walletsSet, (_, list) => list);

const read = <T,>(store: Store<T>) => renderHook(() => useUnit(store)).result.current;

const rowsWith = (text: string) => screen.queryAllByRole('option').filter((row) => row.textContent?.includes(text));

const forms = [
  {
    name: 'single account form',
    Form: BondForm,
    open: () => formModel.formInitiated({ wallet, chain, shards: [treasury] }),
    clearQuery: () => formModel.destinationQueryChanged(''),
    getDestination: () => read(formModel.form.fields.destination.$value),
  },
  {
    name: 'multishard form',
    Form: BondFormShards,
    open: () => formModelShards.formInitiated({ wallet, chain, shards: [treasury] }),
    clearQuery: () => formModelShards.destinationQueryChanged(''),
    getDestination: () => read(formModelShards.$bondForm.fields.destination.$value),
  },
];

const openPayoutField = async (Form: (typeof forms)[number]['Form']) => {
  const user = userEvent.setup();

  render(
    <I18Provider>
      <ThemeProvider>
        <MemoryRouter>
          <Form onGoBack={vi.fn()} />
        </MemoryRouter>
      </ThemeProvider>
    </I18Provider>,
  );
  await user.click(screen.getByRole('radio', { name: /Transferable rewards/ }));

  return { user, field: screen.getByPlaceholderText('Payout account address') };
};

describe('staking-bond-nominate · payout account search', () => {
  beforeAll(() => {
    accountService.accountAvailabilityOnChainAnyOf.registerHandler({ body: () => true, available: () => true });
  });

  afterAll(() => {
    accountService.accountAvailabilityOnChainAnyOf.resetHandlers();
  });

  describe.each(forms)('$name', ({ Form, open, clearQuery, getDestination }) => {
    beforeEach(() => {
      act(() => {
        walletsSet([wallet]);
        accountsSet([treasury, other]);
        contactModel.events.backendContactsReceived([treasuryContact]);
        clearQuery();
        open();
      });
    });

    it('should find an account by the name its row shows and send its address to the form', async () => {
      const { user, field } = await openPayoutField(Form);

      await user.type(field, 'Treasury pay');
      await waitFor(() => expect(rowsWith('Treasury payouts')).toHaveLength(1));
      expect(rowsWith('other-key')).toHaveLength(0);

      await user.click(rowsWith('Treasury payouts')[0]!);

      expect(getDestination()).toBe(displayed(treasury.accountId));
      expect(field).toHaveValue(displayed(treasury.accountId));
    });

    it('should not find an account by the stored name or the wallet name its row does not show', async () => {
      const { user, field } = await openPayoutField(Form);

      for (const hiddenName of ['stored-key', 'Cold storage']) {
        await user.clear(field);
        await user.type(field, hiddenName);
        // Nothing matches, so the only row offers the typed text itself.
        await waitFor(() => expect(screen.getAllByRole('option').map((row) => row.textContent)).toEqual([hiddenName]));
      }
    });

    it('should find an account by the address with the prefix of the chain', async () => {
      const { user, field } = await openPayoutField(Form);

      await user.type(field, displayed(treasury.accountId).slice(0, 12));

      await waitFor(() => expect(rowsWith('Treasury payouts')).toHaveLength(1));
      expect(rowsWith('other-key')).toHaveLength(0);
    });

    it('should accept a pasted address that is listed nowhere', async () => {
      const fresh = displayed(createAccountId('fresh'));
      const { user, field } = await openPayoutField(Form);

      await user.click(field);
      await user.paste(fresh);
      await user.click(await screen.findByRole('option'));

      expect(getDestination()).toBe(fresh);
    });
  });

  it('should find a key held in two wallets under either of its names, in one row', async () => {
    const backupWallet: Wallet = { id: 2, name: 'Backup wallet', type: WalletType.POLKADOT_VAULT, accounts: [] };
    const mainKey = { ...createKey('Main name'), nameType: AccountNameType.CUSTOM };
    const backupKey = { ...mainKey, id: 'backup-key', walletId: backupWallet.id, name: 'Backup name' };
    act(() => {
      walletsSet([wallet, backupWallet]);
      accountsSet([mainKey, backupKey, other]);
      formModel.destinationQueryChanged('');
      formModel.formInitiated({ wallet, chain, shards: [mainKey] });
    });
    const { user, field } = await openPayoutField(BondForm);
    const listed = () => screen.queryAllByRole('option').map((row) => row.textContent);

    await user.type(field, 'Backup');
    await waitFor(() => expect(listed()).toEqual(['Backup name']));

    await user.clear(field);
    await user.type(field, 'Main');
    await waitFor(() => expect(listed()).toEqual(['Main name']));

    // Nothing typed: one row per key, under the name of its first wallet.
    await user.clear(field);
    await waitFor(() => expect(listed()).toEqual(['Main name', 'other-key']));
  });
});
