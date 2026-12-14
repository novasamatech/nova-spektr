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

const NAME_VARIANTS: [title: string, stored: string, typed: string][] = [
  ['a joiner between letters', 'Alice', 'Al\u{200D}ice'],
  ['a selector after a digit', 'Alice 1', 'Alice 1\u{FE0E}'],
  ['a selector after an emoji', '\u{1F680}', '\u{1F680}\u{FE0E}'],
  ['a joiner between emoji', '\u{1F680}\u{1F680}', '\u{1F680}\u{200D}\u{1F680}'],
  ['a doubled space', 'Alice 1', 'Alice  1'],
];

describe('features/contacts/lib/create-contact-form-model', () => {
  it.each(NAME_VARIANTS)('rejects a new contact whose name differs only in %s', async (_, stored, typed) => {
    const { $contactForm } = createCreateFormModel();
    const scope = fork({ values: [[contactModel.$localContacts, [{ ...alice, name: stored }]]] });

    await allSettled($contactForm.fields.name.onChange, { scope, params: typed });

    expect(scope.getState($contactForm.fields.name.$errors).map((error) => error.rule)).toEqual(['exist']);
  });

  it.each(NAME_VARIANTS)('rejects renaming a contact to a name that differs only in %s', async (_, stored, typed) => {
    const { $contactForm, events } = createEditFormModel();
    const scope = fork({ values: [[contactModel.$localContacts, [{ ...alice, name: stored }, bob]]] });

    await allSettled(events.formInitiated, { scope, params: bob });
    await allSettled($contactForm.fields.name.onChange, { scope, params: typed });

    expect(scope.getState($contactForm.fields.name.$errors).map((error) => error.rule)).toEqual(['exist']);
  });

  describe('editing one of two contacts whose names differ only in spacing', () => {
    const contacts = [
      { ...alice, name: 'Alice 1' },
      { ...bob, name: 'Alice  1' },
    ];

    it.each([
      ['rejects the name of the other contact', 'Alice  1', ['exist']],
      ['accepts the unchanged name', 'Alice 1', []],
    ])('%s', async (_, typed, rules) => {
      const { $contactForm, events } = createEditFormModel();
      const scope = fork({ values: [[contactModel.$localContacts, contacts]] });

      await allSettled(events.formInitiated, { scope, params: contacts[0]! });
      await allSettled($contactForm.fields.name.onChange, { scope, params: typed });

      expect(scope.getState($contactForm.fields.name.$errors).map((error) => error.rule)).toEqual(rules);
    });
  });

  it.each([
    ['spacing', 'Alice 1', 'Alice  1'],
    ['a format character', '\u{1F680}', '\u{1F680}\u{FE0E}'],
  ])('accepts a change of only %s in the own name of a contact', async (_, stored, typed) => {
    const { $contactForm, events } = createEditFormModel();
    const contact = { ...alice, name: stored };
    const scope = fork({ values: [[contactModel.$localContacts, [contact, bob]]] });

    await allSettled(events.formInitiated, { scope, params: contact });
    await allSettled($contactForm.fields.name.onChange, { scope, params: typed });

    expect(scope.getState($contactForm.fields.name.$errors)).toEqual([]);
  });

  it('accepts a name that differs in a visible character', async () => {
    const { $contactForm } = createCreateFormModel();
    const scope = fork({ values: [[contactModel.$localContacts, [{ ...alice, name: 'Alice 1' }]]] });

    await allSettled($contactForm.fields.name.onChange, { scope, params: 'Alice 2' });

    expect(scope.getState($contactForm.fields.name.$errors)).toEqual([]);
  });
});
