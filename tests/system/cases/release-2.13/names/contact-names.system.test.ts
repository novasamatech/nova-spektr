import { AddressBookPageElements } from '../../../pages/_elements/AddressBookPageElements';
import { AddressBookPage } from '../../../pages/addressBookPage/AddressBookPage';
import { expect, setupTestMetadata, test } from '../../../utils/baseRegularFixture';
import { type NamesWallet, DEV_ACCOUNTS, namesState, readStoredContacts } from '../../../utils/namesReleaseFixture';
import { captureEvidence, describeReleaseCase } from '../../../utils/releaseEvidence';
import { seedAndBoot } from '../../../utils/seedApp';
import { codePoints, expectExactText } from '../../../utils/textHelpers';

const PR = '#6086';

// The signed-in wallet only lets the app past the onboarding guard.
const OWN_WALLET: NamesWallet = { id: 42, name: 'Release Vault', account: DEV_ACCOUNTS.ferdie, kind: 'vault' };

const ZWJ = '\u{200D}';
const ZWNJ = '\u{200C}';
const TEXT_SELECTOR = '\u{FE0E}';

// Persian "I want": the non-joiner keeps the two parts of the word apart.
const PERSIAN = `\u{645}\u{6CC}${ZWNJ}\u{62E}\u{648}\u{627}\u{647}\u{645}`;
const PERSIAN_WITHOUT_ZWNJ = '\u{645}\u{6CC}\u{62E}\u{648}\u{627}\u{647}\u{645}';
// Devanagari ka + virama + ZWJ + ssa: the joiner chooses the half form of the conjunct.
const DEVANAGARI = `\u{915}\u{94D}${ZWJ}\u{937}`;
// Man, woman, girl joined into one family emoji.
const EMOJI_FAMILY = `\u{1F468}${ZWJ}\u{1F469}${ZWJ}\u{1F467}`;

test.describe('Release 2.13 — contact display names', { tag: ['@release-2.13'] }, () => {
  test.beforeEach(async () => {
    await setupTestMetadata('Address Book', 'Display names (#6086)');
  });

  test('a contact named with a joiner between Latin letters is saved and listed as the plain name', async ({
    page,
  }, testInfo) => {
    describeReleaseCase(testInfo, {
      id: 'R213-A01',
      pr: PR,
      expected: `A contact created with the name "Al${ZWJ}ice" (U+200D inside a Latin word) is saved and listed as "Alice".`,
    });

    await seedAndBoot(page, namesState([OWN_WALLET]));
    const addressBook = new AddressBookPage(page, new AddressBookPageElements());
    await addressBook.open();
    await addressBook.openCreateContact();
    await addressBook.fillContact(`Al${ZWJ}ice`, DEV_ACCOUNTS.bob.address);
    await captureEvidence(
      page,
      testInfo,
      `Add contact form with the name Al+U+200D+ice (${codePoints(`Al${ZWJ}ice`)})`,
    );

    await addressBook.submitButton().click();
    await expect(addressBook.createContactDialog()).toBeHidden();

    const row = addressBook.contactRow('Alice');
    await expect(row).toBeVisible();
    await captureEvidence(page, testInfo, 'Contact list shows the new contact as "Alice"');

    const stored = await readStoredContacts(page);
    expect(stored.map((contact) => codePoints(contact.name))).toEqual([codePoints('Alice')]);
  });

  test('names that differ from an existing one only in format characters, case or inner spaces are refused', async ({
    page,
  }, testInfo) => {
    describeReleaseCase(testInfo, {
      id: 'R213-A02',
      pr: PR,
      expected:
        'With "Alice" and "Alice Bob" saved, the names "Al+ZWJ+ice", "ALICE", "Alice"+U+FE0E and "Alice  Bob" are refused as duplicates; "Alice 2" is accepted.',
    });

    await seedAndBoot(
      page,
      namesState(
        [OWN_WALLET],
        [
          { id: 'release-a02-alice', name: 'Alice', account: DEV_ACCOUNTS.alice },
          { id: 'release-a02-alice-bob', name: 'Alice Bob', account: DEV_ACCOUNTS.bob },
        ],
      ),
    );
    const addressBook = new AddressBookPage(page, new AddressBookPageElements());
    await addressBook.open();
    await addressBook.openCreateContact();
    await addressBook.addressInput().fill(DEV_ACCOUNTS.charlie.address);

    const duplicates: [string, string][] = [
      ['joiner between letters', `Al${ZWJ}ice`],
      ['upper case', 'ALICE'],
      ['text presentation selector', `Alice${TEXT_SELECTOR}`],
      ['doubled inner space', 'Alice  Bob'],
    ];
    const nameError = addressBook.nameExistsError();

    for (const [label, name] of duplicates) {
      await addressBook.nameInput().fill(name);
      await expect(nameError, `"${codePoints(name)}" (${label}) must be refused`).toBeVisible();
      await expect(addressBook.submitButton()).toBeDisabled();
      await captureEvidence(page, testInfo, `Refused as a duplicate: ${label} (${codePoints(name)})`);
    }

    await addressBook.nameInput().fill('Alice 2');
    await expect(nameError).toBeHidden();
    await expect(addressBook.submitButton()).toBeEnabled();
    await captureEvidence(page, testInfo, 'Control: "Alice 2" is accepted');
  });

  test('names whose joiners change how they are drawn are saved exactly as typed', async ({ page }, testInfo) => {
    describeReleaseCase(testInfo, {
      id: 'R213-A03',
      pr: PR,
      expected:
        'A Persian word with U+200C, a Devanagari conjunct with virama + U+200D and an emoji family joined by U+200D are stored and shown unchanged.',
    });

    await seedAndBoot(page, namesState([OWN_WALLET]));
    const addressBook = new AddressBookPage(page, new AddressBookPageElements());
    await addressBook.open();

    const names: [string, string, string][] = [
      ['Persian word with U+200C', PERSIAN, DEV_ACCOUNTS.alice.address],
      ['Devanagari conjunct with virama + U+200D', DEVANAGARI, DEV_ACCOUNTS.bob.address],
      ['emoji family joined by U+200D', EMOJI_FAMILY, DEV_ACCOUNTS.charlie.address],
    ];

    for (const [label, name, address] of names) {
      await addressBook.openCreateContact();
      await addressBook.fillContact(name, address);
      await addressBook.submitButton().click();
      await expect(addressBook.createContactDialog()).toBeHidden();
      await expectExactText(addressBook.contactRow(name).getByText(name, { exact: true }), name);
      await captureEvidence(
        page,
        testInfo,
        `Listed unchanged: ${label} (${codePoints(name)})`,
        addressBook.contactRow(name),
      );
    }

    await captureEvidence(page, testInfo, 'All three contacts in the list');

    const stored = await readStoredContacts(page);
    expect(stored.map((contact) => codePoints(contact.name)).sort()).toEqual(
      names.map(([, name]) => codePoints(name)).sort(),
    );
  });

  test('an imported file numbers repeated names after the last number used, comparing names without format characters', async ({
    page,
  }, testInfo) => {
    describeReleaseCase(testInfo, {
      id: 'R213-A04',
      pr: PR,
      expected:
        'With "Alice" saved, importing "Al+ZWJ+ice", "Alice" and "ALICE" (other addresses) adds "Alice (1)", "Alice (2)" and "ALICE (3)"; an imported "Ali"+U+061C+"ce" with a fresh name is saved as "Alice 2".',
    });

    await seedAndBoot(
      page,
      namesState([OWN_WALLET], [{ id: 'release-a04-alice', name: 'Alice', account: DEV_ACCOUNTS.alice }]),
    );
    const addressBook = new AddressBookPage(page, new AddressBookPageElements());
    await addressBook.open();
    await expect(addressBook.contactRow('Alice')).toBeVisible();
    await captureEvidence(page, testInfo, 'Before the import: only "Alice"');

    await addressBook.importFile('release-a04-contacts.json', [
      { name: `Al${ZWJ}ice`, address: DEV_ACCOUNTS.bob.address },
      { name: 'Alice', address: DEV_ACCOUNTS.charlie.address },
      { name: 'ALICE', address: DEV_ACCOUNTS.dave.address },
      { name: 'Ali\u{061C}ce 2', address: DEV_ACCOUNTS.eve.address },
    ]);

    await expect(addressBook.importSuccessToast()).toBeVisible();
    for (const name of ['Alice (1)', 'Alice (2)', 'ALICE (3)', 'Alice 2']) {
      await expect(addressBook.contactRow(name), `"${name}" must be listed`).toBeVisible();
    }
    await captureEvidence(page, testInfo, 'After the import: Alice (1), Alice (2), ALICE (3) and Alice 2');

    const stored = await readStoredContacts(page);
    const byAccount = Object.fromEntries(stored.map((contact) => [contact.accountId, codePoints(contact.name)]));
    expect(byAccount).toEqual({
      [DEV_ACCOUNTS.alice.accountId]: codePoints('Alice'),
      [DEV_ACCOUNTS.bob.accountId]: codePoints('Alice (1)'),
      [DEV_ACCOUNTS.charlie.accountId]: codePoints('Alice (2)'),
      [DEV_ACCOUNTS.dave.accountId]: codePoints('ALICE (3)'),
      [DEV_ACCOUNTS.eve.accountId]: codePoints('Alice 2'),
    });
  });

  test('contact search ignores format characters in the query and in the names', async ({ page }, testInfo) => {
    describeReleaseCase(testInfo, {
      id: 'R213-A06',
      pr: PR,
      expected:
        'Searching "Alice" or "Al+ZWJ+ice" finds the contact "Alice"; the Persian name with U+200C is found by the query typed with and without it.',
    });

    await seedAndBoot(
      page,
      namesState(
        [OWN_WALLET],
        [
          { id: 'release-a06-alice', name: 'Alice', account: DEV_ACCOUNTS.alice },
          { id: 'release-a06-bob', name: 'Bob', account: DEV_ACCOUNTS.bob },
          { id: 'release-a06-persian', name: PERSIAN, account: DEV_ACCOUNTS.charlie },
        ],
      ),
    );
    const addressBook = new AddressBookPage(page, new AddressBookPageElements());
    await addressBook.open();
    await expect(addressBook.contactRow('Bob')).toBeVisible();

    const queries: [string, string, string][] = [
      ['plain query', 'Alice', 'Alice'],
      ['query with U+200D between letters', `Al${ZWJ}ice`, 'Alice'],
      ['Persian query with U+200C', PERSIAN, PERSIAN],
      ['Persian query without U+200C', PERSIAN_WITHOUT_ZWNJ, PERSIAN],
    ];

    for (const [label, query, expectedName] of queries) {
      await addressBook.search(query);
      await expect(addressBook.contactRow(expectedName), `${label} must find "${expectedName}"`).toBeVisible();
      await expect(addressBook.contactRow('Bob')).toBeHidden();
      await expect(addressBook.emptySearchLabel()).toBeHidden();
      await captureEvidence(page, testInfo, `Search, ${label} (${codePoints(query)}): "${expectedName}" found`);
    }
  });
});
