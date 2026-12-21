import { expect, setupTestMetadata, test } from '../../../utils/baseRegularFixture';
import {
  DEV_ACCOUNTS,
  NamesAddressBookPage,
  UI_TEXT,
  blockChains,
  codePoints,
  expectExactText,
  mockAddressBookBackend,
  seedAppState,
} from '../../../utils/namesReleaseFixture';
import { captureEvidence, describeReleaseCase } from '../../../utils/releaseEvidence';

const BACKEND_URL = 'https://mock-address-book.e2e';

// Persisted by `aggregates/backend` (`backend-configuration-model`) in `spektr-cache`.
const BACKEND_URL_STORE_KEY = 'address-book-backend-url';

const backendContact = (id: string, name: string, accountId: string) => ({
  id,
  name,
  accountId,
  chain: null,
  derivationPath: null,
  ownerAccountId: null,
  signatories: null,
  threshold: null,
  contactFieldOptions: [],
});

test.describe('Release 2.13 — address book backend contact names', { tag: ['@release-2.13'] }, () => {
  test.beforeEach(async ({ page, baseURL }) => {
    await setupTestMetadata('Address Book', 'Display names (#6086)');
    await blockChains(page, baseURL);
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
      baseUrl: BACKEND_URL,
      session: { accountId: DEV_ACCOUNTS.ferdie.accountId, permissions: ['contacts:read'] },
      contacts: rawNames.map(([raw, , accountId], index) => backendContact(`release-a07-${index}`, raw, accountId)),
    });
    await seedAppState(page, {
      wallets: [{ id: 42, name: 'Release Vault', account: DEV_ACCOUNTS.ferdie, kind: 'vault' }],
      persistedStores: { [BACKEND_URL_STORE_KEY]: BACKEND_URL },
    });

    const addressBook = new NamesAddressBookPage(page);
    await addressBook.open();
    const externalTab = page.getByRole('tab', { name: UI_TEXT.externalSourceTab });
    await externalTab.click();

    for (const [raw, shown] of rawNames) {
      const row = addressBook.contactRow(shown);
      await expect(row, `backend name ${codePoints(raw)} must be listed as "${shown}"`).toBeVisible({
        timeout: 30_000,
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
