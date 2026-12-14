import { attach, combine, createEffect, createEvent, restore, sample } from 'effector';

import { storageService } from '@/shared/api/storage';
import { type LocalContact, type Wallet, AccountNameType } from '@/shared/core';
import { createForm } from '@/shared/forms/createForm';
import { type ValidationError } from '@/shared/forms/types';
import { getNameComparisonKey, sanitizeDisplayName, toAddress } from '@/shared/lib/utils';
import { type AnyAccount, accountService, accounts } from '@/domains/network';
import { contactModel } from '@/entities/contact';
import { walletModel, walletUtils } from '@/entities/wallet';

export type Callbacks = {
  onSubmit: () => void;
  onClose: () => void;
};

const callbackChanged = createEvent<Callbacks>();
const $callbacks = restore(callbackChanged, null);

const formInitiated = createEvent<Wallet>();
const $walletToEdit = restore(formInitiated, null);

type SourceParams = {
  walletToEdit: Wallet;
  wallets: Wallet[];
};

// Compares with the stored name as it is, so that submitting an unchanged name in
// an old form still saves its sanitized form.
const isSameWalletName = (name: string, wallet: Wallet): boolean => {
  return name.toLowerCase() === wallet.name.toLowerCase();
};

const validateWalletName = (value: string, params: SourceParams): ValidationError[] => {
  const errors: ValidationError[] = [];
  const name = sanitizeDisplayName(value);

  if (!name) {
    errors.push({ message: 'walletDetails.common.nameRequiredError' });
    return errors;
  }

  // An unchanged name passes even when another wallet already shares its key
  const isUnchanged = name.toLowerCase() === sanitizeDisplayName(params.walletToEdit.name).toLowerCase();
  const nameKey = getNameComparisonKey(name);
  // The edited wallet may come with a resolved name that differs from its stored one
  const otherWallets = params.wallets.filter((wallet) => wallet.id !== params.walletToEdit.id);
  const isUnique = otherWallets.every((wallet) => getNameComparisonKey(wallet.name) !== nameKey);

  if (!isUnchanged && !isUnique) {
    errors.push({ message: 'walletDetails.common.nameExistsError' });
  }

  return errors;
};

const $walletForm = createForm<{ name: string }>({
  fields: {
    name: {
      defaultValue: '',
      validator: () => ({
        source: combine({
          walletToEdit: $walletToEdit,
          wallets: walletModel.$wallets,
        }),
        fn: (value: string, _: unknown, params: SourceParams) => validateWalletName(value, params),
      }),
    },
  },
  validateOn: ['submit'],
});

const renameWalletFx = createEffect(async ({ id, accounts: walletAccounts, ...rest }: Wallet): Promise<Wallet> => {
  await storageService.wallets.update(id, rest);
  await accounts.updateAccounts(walletAccounts);

  return { id, accounts: walletAccounts, ...rest };
});

const syncContactsOnWalletRenameFx = createEffect(
  async ({
    wallet,
    existingContacts,
    allAccounts,
  }: {
    wallet: Wallet;
    existingContacts: LocalContact[];
    allAccounts: AnyAccount[];
  }) => {
    const walletAccounts = accountService.filterAccountsByWallet(allAccounts, wallet.id);
    if (walletAccounts.length === 0) return;

    const mainAccountId = accountService.getWalletAccountId(wallet, allAccounts);

    if (!mainAccountId) return;

    const existingContact = existingContacts.find((contact) => contact.accountId === mainAccountId);

    if (existingContact) {
      if (existingContact.name !== wallet.name) {
        await contactModel.effects.updateContactsFx([
          {
            ...existingContact,
            name: wallet.name,
          },
        ]);
      }
    } else {
      await contactModel.effects.createContactsFx([
        {
          name: wallet.name,
          address: toAddress(mainAccountId),
          accountId: mainAccountId,
          source: 'local',
        },
      ]);
    }
  },
);

const syncContactsOnWalletRenameAttachedFx = attach({
  source: {
    contacts: contactModel.$localContacts,
    accounts: accounts.$list,
  },
  mapParams: (wallet: Wallet, source) => ({
    wallet,
    existingContacts: source.contacts,
    allAccounts: source.accounts,
  }),
  effect: syncContactsOnWalletRenameFx,
});

sample({
  clock: formInitiated,
  target: $walletForm.reset,
});

sample({
  clock: formInitiated,
  fn: ({ name }) => name,
  target: $walletForm.fields.name.change,
});

// The typed name is sanitized once here; the wallet, its accounts and the synced
// local contact all receive this value.
const submittedName = sample({
  clock: $walletForm.submit.doneData,
  fn: ({ name }) => sanitizeDisplayName(name),
});

sample({
  clock: submittedName,
  source: $walletToEdit,
  filter: (walletToEdit: Wallet | null, name): boolean => {
    if (!walletToEdit) return false;
    return !isSameWalletName(name, walletToEdit);
  },
  fn: (walletToEdit, name) => {
    const wallet = walletToEdit!;
    const accounts = walletUtils.isPolkadotVault(wallet)
      ? wallet.accounts
      : wallet.accounts?.map((acc) => ({ ...acc, name, nameType: AccountNameType.CUSTOM }));

    return { ...wallet, name, accounts };
  },
  target: renameWalletFx,
});

sample({
  clock: submittedName,
  source: $walletToEdit,
  filter: (walletToEdit: Wallet | null, name): boolean => {
    if (!walletToEdit) return false;
    return isSameWalletName(name, walletToEdit);
  },
  target: attach({
    source: $callbacks,
    effect: (state) => state?.onClose(),
  }),
});

const $renamedWallet = restore(renameWalletFx.doneData, null);

sample({
  clock: renameWalletFx.doneData,
  target: syncContactsOnWalletRenameAttachedFx,
});

sample({
  clock: syncContactsOnWalletRenameAttachedFx.done,
  source: $renamedWallet,
  filter: Boolean,
  fn: (wallet) => {
    return {
      walletId: wallet.id,
      data: wallet,
    };
  },
  target: walletModel.events.updateWallet,
});

sample({
  clock: syncContactsOnWalletRenameAttachedFx.done,
  target: attach({
    source: $callbacks,
    effect: (state) => state?.onSubmit(),
  }),
});

export const renameWalletModel = {
  $walletForm,
  $walletToEdit,

  callbackChanged,
  formInitiated,

  __test: {
    syncContactsOnWalletRenameFx,
    validateWalletName,
  },
};
