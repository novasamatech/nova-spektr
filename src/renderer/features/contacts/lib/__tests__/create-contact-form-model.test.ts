import { allSettled, fork } from 'effector';
import { describe, expect, it } from 'vitest';

import { type LocalContact } from '@/shared/core';
import { TEST_ACCOUNTS, toAddress } from '@/shared/lib/utils';
import { contactModel } from '@/entities/contact';
import { createCreateFormModel, createEditFormModel } from '../create-contact-form-model';

const createLocalContact = (id: string, name: string, accountId: LocalContact['accountId']): LocalContact => ({
  id,
  name,
  address: toAddress(accountId),
  accountId,
  source: 'local',
});

const alice = createLocalContact('alice', 'Alice', TEST_ACCOUNTS[0]);
const bob = createLocalContact('bob', 'Bob', TEST_ACCOUNTS[1]);

const NAME_WITH_JOINER = 'Al\u{200D}ice';

describe('features/contacts/lib/create-contact-form-model', () => {
  it('rejects a new contact whose name differs from an existing one only by a joiner', async () => {
    const { $contactForm } = createCreateFormModel();
    const scope = fork({ values: [[contactModel.$localContacts, [alice]]] });

    await allSettled($contactForm.fields.name.onChange, { scope, params: NAME_WITH_JOINER });

    expect(scope.getState($contactForm.fields.name.$errors).map((error) => error.rule)).toEqual(['exist']);
  });

  it('rejects renaming a contact to a name that differs from another one only by a joiner', async () => {
    const { $contactForm, events } = createEditFormModel();
    const scope = fork({ values: [[contactModel.$localContacts, [alice, bob]]] });

    await allSettled(events.formInitiated, { scope, params: bob });
    await allSettled($contactForm.fields.name.onChange, { scope, params: NAME_WITH_JOINER });

    expect(scope.getState($contactForm.fields.name.$errors).map((error) => error.rule)).toEqual(['exist']);
  });
});
