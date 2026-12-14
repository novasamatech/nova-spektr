import { act, render, renderHook, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { type Store, createEvent } from 'effector';
import { useUnit } from 'effector-react';
import { MemoryRouter } from 'react-router-dom';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { type BackendContact, type Chain, type Wallet, RewardsDestination, WalletType } from '@/shared/core';
import { I18Provider } from '@/shared/i18n';
import { toAddress } from '@/shared/lib/utils';
import { createAccountId, createVaultChainAccount, dotAsset, polkadotAssetHubChain } from '@/shared/mocks';
import { ThemeProvider } from '@/shared/ui-kit';
import { type AnyAccount, accounts } from '@/domains/network';
import { contactModel } from '@/entities/contact';
import { networkModel } from '@/entities/network';
import { walletModel } from '@/entities/wallet';
import { newPositionFlowModel } from '../../model/new-position-flow';
import { InitStep } from '../InitStep';

const chain: Chain = { ...polkadotAssetHubChain, assets: [dotAsset] };
const displayed = (accountId: AnyAccount['accountId']) => toAddress(accountId, { prefix: chain.addressPrefix });

const wallet: Wallet = { id: 1, name: 'Vault', type: WalletType.POLKADOT_VAULT, accounts: [] };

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
const chainsSet = createEvent<Record<Chain['chainId'], Chain>>();
networkModel.$chains.on(chainsSet, (_, chains) => chains);

const read = <T,>(store: Store<T>) => renderHook(() => useUnit(store)).result.current;

// Without layout the popover reads as detached and is marked invisible, hence `hidden` and no pointer check.
const listedRows = () => screen.queryAllByRole('option', { hidden: true });
const rowsWith = (text: string) => listedRows().filter((row) => row.textContent?.includes(text));

const renderStep = () => {
  const user = userEvent.setup({ pointerEventsCheck: 0 });

  render(
    <I18Provider>
      <ThemeProvider>
        <MemoryRouter>
          <InitStep />
        </MemoryRouter>
      </ThemeProvider>
    </I18Provider>,
  );

  return { user, field: screen.getByPlaceholderText('Payout account') };
};

const openPayoutField = async () => {
  const { user, field } = renderStep();
  await user.click(screen.getByRole('radio', { name: /Pay rewards to an account/ }));
  await user.click(field);
  await waitFor(() => expect(rowsWith('other-key')).not.toHaveLength(0));

  return { user, field };
};

describe('staking-new-position-flow · rewards destination', () => {
  beforeAll(() => {
    // The amount field asks the price service for the fiat value.
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json({ polkadot: { usd: 1, usd_24h_change: 0 } })),
    );
  });

  afterAll(() => {
    vi.unstubAllGlobals();
  });

  beforeEach(() => {
    act(() => {
      newPositionFlowModel.flowClosed();
      chainsSet({ [chain.chainId]: chain });
      walletsSet([wallet]);
      accountsSet([treasury, other]);
      contactModel.events.backendContactsReceived([treasuryContact]);
      newPositionFlowModel.newPositionRequested();
    });
  });

  it('should list an account by the name on screen, spaces included', async () => {
    const { user, field } = await openPayoutField();

    await user.type(field, 'Treasury pay');

    expect(field).toHaveValue('Treasury pay');
    await waitFor(() => expect(rowsWith('other-key')).toHaveLength(0));
    expect(rowsWith('Treasury payouts')).not.toHaveLength(0);
  });

  it('should not list an account by the stored name the row does not show', async () => {
    const { user, field } = await openPayoutField();

    await user.type(field, 'stored-key');

    await waitFor(() => expect(listedRows()).toHaveLength(0));
  });

  it('should send the address of the picked account to the model', async () => {
    const { user, field } = await openPayoutField();

    await user.type(field, 'Treasury pay');
    await waitFor(() => expect(rowsWith('Treasury payouts')).not.toHaveLength(0));
    await user.click(rowsWith('Treasury payouts')[0]!);

    await waitFor(() => expect(field).toHaveValue(displayed(treasury.accountId)));
    expect(read(newPositionFlowModel.$destination)).toBe(displayed(treasury.accountId));
    expect(read(newPositionFlowModel.$destinationType)).toBe(RewardsDestination.TRANSFERABLE);
    expect(read(newPositionFlowModel.$isDestinationValid)).toBe(true);
  });

  it('should keep a row picked after reaching the field by keyboard while Restake is selected', async () => {
    const { user, field } = renderStep();
    act(() => field.focus());
    await waitFor(() => expect(rowsWith('Treasury payouts')).not.toHaveLength(0));

    await user.click(rowsWith('Treasury payouts')[0]!);

    await waitFor(() => expect(field).toHaveValue(displayed(treasury.accountId)));
    expect(read(newPositionFlowModel.$destinationType)).toBe(RewardsDestination.TRANSFERABLE);
    expect(read(newPositionFlowModel.$destination)).toBe(displayed(treasury.accountId));
  });

  it('should keep the text and the list in step after switching to Restake and back', async () => {
    const { user, field } = await openPayoutField();
    await user.type(field, 'Treasury pay');

    await user.click(screen.getByRole('radio', { name: /Restake rewards/ }));
    await user.click(screen.getByRole('radio', { name: /Pay rewards to an account/ }));
    await user.click(field);

    expect(field).toHaveValue('Treasury pay');
    await waitFor(() => expect(rowsWith('Treasury payouts')).not.toHaveLength(0));
    expect(rowsWith('other-key')).toHaveLength(0);
  });

  it('should accept a pasted address that is listed nowhere', async () => {
    const fresh = displayed(createAccountId('fresh'));
    const { user, field } = await openPayoutField();

    await user.paste(fresh);

    await waitFor(() => expect(listedRows()).toHaveLength(1));
    expect(field).toHaveValue(fresh);
    expect(read(newPositionFlowModel.$destination)).toBe(fresh);
    expect(read(newPositionFlowModel.$isDestinationValid)).toBe(true);
  });

  it('should flag an unfinished address', async () => {
    const { user, field } = await openPayoutField();

    await user.type(field, 'nobody');

    expect(await screen.findByText('Enter a valid address')).toBeInTheDocument();
    expect(read(newPositionFlowModel.$isDestinationValid)).toBe(false);
  });
});
