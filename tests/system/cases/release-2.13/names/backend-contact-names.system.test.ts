import { AddressBookPageElements } from '../../../pages/_elements/AddressBookPageElements';
import { AddressBookPage } from '../../../pages/addressBookPage/AddressBookPage';
import { MOCK_ADDRESS_BOOK_URL, backendContact, mockAddressBookBackend } from '../../../utils/addressBookBackendMock';
import { expect, setupTestMetadata, test } from '../../../utils/baseRegularFixture';
import { DEV_ACCOUNTS, namesState } from '../../../utils/namesReleaseFixture';
import { captureEvidence, describeReleaseCase } from '../../../utils/releaseEvidence';
import { EFFECTOR_CACHE_KEYS, seedAndBoot } from '../../../utils/seedApp';
import { codePoints, expectExactText } from '../../../utils/textHelpers';

const CONTACT_TIMEOUT_MS = 30_000;

test.describe('Release 2.13 — address book backend contact names', { tag: ['@release-2.13'] }, () => {
  test.beforeEach(async () => {
    await setupTestMetadata('Address Book', 'Display names (#6086)');
  });

  test('contacts from the address book backend are shown without format characters', async ({ page }, testInfo) => {
    describeReleaseCase(testInfo, {
      id: 'R213-A07',
      pr: '#6086',
      expected:
        'Backend contacts named "Al+U+200D+ice", "Ch+U+061C+arlie", "Da"+tag characters+"ve" and "Eve" wrapped in U+202E/U+200B are listed as "Alice", "Charlie", "Dave" and "Eve".',
    });

    const rawNames: [string, string, string][] = [
      [`Al\u{200D}ice`, 'Alice', DEV_ACCOUNTS.alice.accountId],
      [`Ch\u{061C}arlie`, 'Charlie', DEV_ACCOUNTS.charlie.accountId],
      [`Da\u{E0041}\u{E0042}ve`, 'Dave', DEV_ACCOUNTS.dave.accountId],
      [`\u{202E}Eve\u{200B}`, 'Eve', DEV_ACCOUNTS.eve.accountId],
    ];

    const backend = await mockAddressBookBackend(page, {
      baseUrl: MOCK_ADDRESS_BOOK_URL,
      session: { accountId: DEV_ACCOUNTS.ferdie.accountId, permissions: ['contacts:read'] },
      contacts: rawNames.map(([raw, , accountId], index) => backendContact(`release-a07-${index}`, raw, accountId)),
    });
    await seedAndBoot(page, {
      ...namesState([{ id: 42, name: 'Release Vault', account: DEV_ACCOUNTS.ferdie, kind: 'vault' }]),
      effectorCache: { [EFFECTOR_CACHE_KEYS.addressBookBackendUrl]: MOCK_ADDRESS_BOOK_URL },
    });

    const addressBook = new AddressBookPage(page, new AddressBookPageElements());
    await addressBook.open();
    await addressBook.openExternalSource();

    for (const [raw, shown] of rawNames) {
      const row = addressBook.contactRow(shown);
      await expect(row, `backend name ${codePoints(raw)} must be listed as "${shown}"`).toBeVisible({
        timeout: CONTACT_TIMEOUT_MS,
      });
      await expectExactText(row.getByText(shown, { exact: true }), shown);
    }
    await captureEvidence(
      page,
      testInfo,
      'External source tab: Alice, Charlie, Dave and Eve without hidden characters',
    );

    expect(backend.requests.some((request) => request.path === '/contacts')).toBe(true);
  });
});
