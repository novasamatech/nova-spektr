import { beforeEach, describe, expect, it, vi } from 'vitest';

const { authFetchMock } = vi.hoisted(() => ({ authFetchMock: vi.fn() }));

vi.mock('@/shared/api/backend-fetch', () => ({ authFetch: authFetchMock }));

import { AccountNameType, CryptoType, SigningType, isBackendContact } from '@/shared/core';
import { toAddress, toShortAddress } from '@/shared/lib/utils';
import { type AnyAccount, accountService } from '@/domains/network';

import { HttpError, backendContactsService } from './service';

// Generic-substrate SS58 address (prefix 42) so toAccountId/toAddress decode predictably.
// toAddress() re-encodes with SS58_DEFAULT_PREFIX (0, Polkadot mainnet), so the mapped
// `address` differs from the raw input — see ALICE_POLKADOT_ADDRESS below.
const ALICE_ADDRESS = '5GrwvaEF5zXb26Fz9rcQpDWS57CtERHpNehXCPcNoHGKutQY';
const ALICE_POLKADOT_ADDRESS = '15oF4uVJwmo4TdGW7VfQxNLavjCXviqxT9S1MgbjMNHr6Sp5';

function rawContact(overrides: Record<string, unknown> = {}) {
  return {
    id: 'c-1',
    name: 'Alice',
    accountId: ALICE_ADDRESS,
    ...overrides,
  };
}

function jsonResponse(body: unknown, status = 200) {
  return { ok: status >= 200 && status < 300, status, headers: {}, body: JSON.stringify(body) };
}

describe('backendContactsService.fetchAllContacts', () => {
  beforeEach(() => {
    authFetchMock.mockReset();
  });

  it('requests a single page when total <= pageSize', async () => {
    authFetchMock.mockResolvedValueOnce(jsonResponse({ data: [rawContact()], total: 1 }));

    const result = await backendContactsService.fetchAllContacts('https://backend.test');

    expect(authFetchMock).toHaveBeenCalledTimes(1);
    expect(authFetchMock).toHaveBeenCalledWith('https://backend.test/contacts?page=1&pageSize=100', {
      method: 'GET',
      headers: { 'Content-Type': 'application/json' },
    });
    expect(result).toHaveLength(1);
    expect(result[0]!.name).toBe('Alice');
  });

  it('falls back to items.length when no total/count/totalCount field is present', async () => {
    authFetchMock.mockResolvedValueOnce(jsonResponse({ data: [rawContact(), rawContact({ id: 'c-2', name: 'Bob' })] }));

    const result = await backendContactsService.fetchAllContacts('https://backend.test');

    expect(authFetchMock).toHaveBeenCalledTimes(1);
    expect(result).toHaveLength(2);
  });

  it('requests pages 2 and 3 in parallel (before either resolves) and preserves page order even when they resolve out of order', async () => {
    // total = 250, pageSize = 100 -> 3 pages
    const page1 = Array.from({ length: 100 }, (_, i) => rawContact({ id: `p1-${i}`, name: `P1-${i}` }));
    const page2 = Array.from({ length: 100 }, (_, i) => rawContact({ id: `p2-${i}`, name: `P2-${i}` }));
    const page3 = Array.from({ length: 50 }, (_, i) => rawContact({ id: `p3-${i}`, name: `P3-${i}` }));

    const requestedUrls: string[] = [];

    let resolvePage2!: (value: ReturnType<typeof jsonResponse>) => void;
    let resolvePage3!: (value: ReturnType<typeof jsonResponse>) => void;
    const page2Response = new Promise<ReturnType<typeof jsonResponse>>(resolve => {
      resolvePage2 = resolve;
    });
    const page3Response = new Promise<ReturnType<typeof jsonResponse>>(resolve => {
      resolvePage3 = resolve;
    });

    authFetchMock.mockImplementation((url: string) => {
      requestedUrls.push(url);
      if (url.includes('page=1&')) return Promise.resolve(jsonResponse({ data: page1, total: 250 }));
      if (url.includes('page=2&')) return page2Response;
      if (url.includes('page=3&')) return page3Response;
      return Promise.reject(new Error(`unexpected url: ${url}`));
    });

    const resultPromise = backendContactsService.fetchAllContacts('https://backend.test');

    // Flush microtasks so page 1 resolves and pages 2 & 3 get dispatched, without
    // resolving either deferred page yet — proves 2 and 3 are in flight simultaneously.
    await new Promise(resolve => setTimeout(resolve, 0));

    expect(authFetchMock).toHaveBeenCalledTimes(3);
    expect(requestedUrls).toContain('https://backend.test/contacts?page=2&pageSize=100');
    expect(requestedUrls).toContain('https://backend.test/contacts?page=3&pageSize=100');

    // Resolve page 3 before page 2 — if the code re-sorted by resolution order instead of
    // page number, this would surface as P3 rows landing where P2 rows are expected.
    resolvePage3(jsonResponse({ data: page3, total: 250 }));
    await new Promise(resolve => setTimeout(resolve, 0));
    resolvePage2(jsonResponse({ data: page2, total: 250 }));

    const result = await resultPromise;

    expect(result).toHaveLength(250);
    expect(result[0]!.name).toBe('P1-0');
    expect(result[100]!.name).toBe('P2-0');
    expect(result[200]!.name).toBe('P3-0');
  });

  it.each([
    ['data', 'total'],
    ['items', 'count'],
    ['contacts', 'totalCount'],
    ['results', 'total'],
  ])('unwraps the "%s" items key together with the "%s" total key', async (itemsKey, totalKey) => {
    authFetchMock.mockResolvedValueOnce(jsonResponse({ [itemsKey]: [rawContact()], [totalKey]: 1 }));

    const result = await backendContactsService.fetchAllContacts('https://backend.test');

    expect(result).toHaveLength(1);
    expect(result[0]!.name).toBe('Alice');
  });

  it('skips invalid rows but keeps valid ones, warning for each skip', async () => {
    const invalidRow = { id: 'bad', name: 'Bad Contact' }; // missing required `accountId` -> fails zod
    const validRow = rawContact({ id: 'good', name: 'Good Contact' });

    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

    authFetchMock.mockResolvedValueOnce(jsonResponse({ data: [invalidRow, validRow], total: 2 }));

    const result = await backendContactsService.fetchAllContacts('https://backend.test');

    expect(result).toHaveLength(1);
    expect(result[0]!.id).toBe('good');
    expect(warnSpy).toHaveBeenCalledWith('[BackendContacts] Skipping invalid contact:', expect.any(String), invalidRow);

    warnSpy.mockRestore();
  });

  it('groups contactFieldOptions by field and carries multisig signatories/threshold', async () => {
    const entityField = { id: 'f-entity', name: 'Entity', multiSelect: true };
    const categoryField = { id: 'f-category', name: 'Category', multiSelect: false };

    const raw = rawContact({
      id: 'multi-1',
      name: 'Treasury Multisig',
      chain: { chainId: '0x91b171bb158e2d3848fa23a9f1c25182fb8e20313b2c1eb49219da7a70ce90c', name: 'Polkadot' },
      derivationPath: '//hard/soft',
      ownerAccountId: '0xowner',
      signatories: ['0xsig1', '0xsig2'],
      threshold: 2,
      contactFieldOptions: [
        { fieldOption: { id: 'fo-nova', value: 'Nova Wallet', field: entityField } },
        { fieldOption: { id: 'fo-foundation', value: 'Foundation', field: entityField } },
        { fieldOption: { id: 'fo-defi', value: 'DeFi', field: categoryField } },
        // Rows without the field relation cannot be attributed and are skipped.
        { fieldOption: { id: 'fo-orphan', value: 'Orphan', field: null } },
      ],
    });

    authFetchMock.mockResolvedValueOnce(jsonResponse({ data: [raw], total: 1 }));

    const [contact] = await backendContactsService.fetchAllContacts('https://backend.test');

    if (!contact || !isBackendContact(contact)) {
      throw new Error('expected a backend contact');
    }

    expect(contact.fields).toEqual([
      {
        fieldId: 'f-entity',
        fieldName: 'Entity',
        multiSelect: true,
        values: [
          { optionId: 'fo-nova', value: 'Nova Wallet' },
          { optionId: 'fo-foundation', value: 'Foundation' },
        ],
      },
      {
        fieldId: 'f-category',
        fieldName: 'Category',
        multiSelect: false,
        values: [{ optionId: 'fo-defi', value: 'DeFi' }],
      },
    ]);
    expect(contact.signatories).toEqual(['0xsig1', '0xsig2']);
    expect(contact.threshold).toBe(2);
    expect(contact.chainId).toBe('0x91b171bb158e2d3848fa23a9f1c25182fb8e20313b2c1eb49219da7a70ce90c');
    expect(contact.chainName).toBe('Polkadot');
    expect(contact.derivationPath).toBe('//hard/soft');
    expect(contact.ownerAccountId).toBe('0xowner');
    expect(contact.address).toBe(ALICE_POLKADOT_ADDRESS);
  });

  it('defaults fields/signatories/threshold when absent', async () => {
    authFetchMock.mockResolvedValueOnce(jsonResponse({ data: [rawContact()], total: 1 }));

    const [contact] = await backendContactsService.fetchAllContacts('https://backend.test');

    if (!contact || !isBackendContact(contact)) {
      throw new Error('expected a backend contact');
    }

    expect(contact.fields).toEqual([]);
    expect(contact.signatories).toBeNull();
    expect(contact.threshold).toBeNull();
  });

  it('throws HttpError with the status and body on a non-2xx response', async () => {
    authFetchMock.mockResolvedValueOnce({ ok: false, status: 500, headers: {}, body: 'Internal Server Error' });

    await expect(backendContactsService.fetchAllContacts('https://backend.test')).rejects.toBeInstanceOf(HttpError);

    authFetchMock.mockResolvedValueOnce({ ok: false, status: 500, headers: {}, body: 'Internal Server Error' });

    await expect(backendContactsService.fetchAllContacts('https://backend.test')).rejects.toMatchObject({
      status: 500,
      message: expect.stringContaining('Internal Server Error'),
    });
  });

  describe('unstable paging', () => {
    // The backend pages with OFFSET over an order that is not unique (contacts
    // sharing a name), so two page queries can return the same row and skip
    // another. A contact missing from the list silently drops its name from
    // every wallet row that should show it.
    const page = (prefix: string, length: number) =>
      Array.from({ length }, (_, i) => rawContact({ id: `${prefix}-${i}`, name: `${prefix}-${i}` }));

    const serve = (pagesByAttempt: Record<number, unknown[]>[], total: number) => {
      let attempt = -1;
      authFetchMock.mockImplementation((url: string) => {
        const pageNumber = Number(/page=(\d+)&/.exec(url)?.[1]);
        if (pageNumber === 1) attempt += 1;
        return Promise.resolve(jsonResponse({ data: pagesByAttempt[attempt]?.[pageNumber] ?? [], total }));
      });
    };

    it('drops a contact repeated across pages and refetches to recover the one it pushed out', async () => {
      const first = page('a', 100);
      const second = page('b', 100);
      const shiftedSecond = [first[99], ...second.slice(0, 99)];

      serve(
        [
          { 1: first, 2: shiftedSecond },
          { 1: first, 2: second },
        ],
        200,
      );

      const result = await backendContactsService.fetchAllContacts('https://backend.test');

      expect(result.map(c => c.id)).toEqual([...first, ...second].map(c => c.id));
      expect(authFetchMock).toHaveBeenCalledTimes(4);
    });

    it('does not refetch when every row arrived, counting rows skipped as invalid', async () => {
      const first = page('a', 100);
      const second = [...page('b', 99), { id: 'broken', name: 'Broken' }];
      vi.spyOn(console, 'warn').mockImplementation(() => undefined);

      serve([{ 1: first, 2: second }], 200);

      const result = await backendContactsService.fetchAllContacts('https://backend.test');

      expect(result).toHaveLength(199);
      expect(authFetchMock).toHaveBeenCalledTimes(2);
    });

    it('keeps the first pass when the refetch fails instead of dropping every contact', async () => {
      const first = page('a', 100);
      const shiftedSecond = [first[99], ...page('b', 99)];
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      let pageOneCalls = 0;

      authFetchMock.mockImplementation((url: string) => {
        if (url.includes('page=1&')) {
          pageOneCalls += 1;
          if (pageOneCalls > 1) return Promise.reject(new Error('network down'));
          return Promise.resolve(jsonResponse({ data: first, total: 200 }));
        }
        return Promise.resolve(jsonResponse({ data: shiftedSecond, total: 200 }));
      });

      const result = await backendContactsService.fetchAllContacts('https://backend.test');

      expect(result).toHaveLength(199);
      expect(warn).toHaveBeenCalledWith(
        expect.stringContaining('[BackendContacts] Refetch of an incomplete contact list failed'),
        expect.any(Error),
      );
    });

    it('returns what it has and warns when the list is still incomplete after the refetch', async () => {
      const first = page('a', 100);
      const shiftedSecond = [first[99], ...page('b', 99)];
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

      serve(
        [
          { 1: first, 2: shiftedSecond },
          { 1: first, 2: shiftedSecond },
        ],
        200,
      );

      const result = await backendContactsService.fetchAllContacts('https://backend.test');

      expect(result).toHaveLength(199);
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('[BackendContacts] Incomplete contact list'));
    });
  });
});

describe('backendContactsService.fetchAllContacts display names', () => {
  beforeEach(() => {
    authFetchMock.mockReset();
  });

  it('removes invisible and control characters from names, chain names and field values', async () => {
    authFetchMock.mockResolvedValueOnce(
      jsonResponse({
        data: [
          rawContact({
            name: '\u202EAlice\u200B\n',
            chain: { chainId: '0x01', name: 'Polkadot\u2066' },
            contactFieldOptions: [
              {
                fieldOption: {
                  id: 'o-1',
                  value: 'Team\u2028A',
                  field: { id: 'f-1', name: '\uFEFFDepartment', multiSelect: false },
                },
              },
            ],
          }),
        ],
        total: 1,
      }),
    );

    const [contact] = await backendContactsService.fetchAllContacts('https://backend.test');

    expect(contact).toMatchObject({
      name: 'Alice',
      chainName: 'Polkadot',
      fields: [{ fieldId: 'f-1', fieldName: 'Department', values: [{ optionId: 'o-1', value: 'Team A' }] }],
    });
  });

  it('normalizes names to NFC', async () => {
    authFetchMock.mockResolvedValueOnce(jsonResponse({ data: [rawContact({ name: 'José' })], total: 1 }));

    const [contact] = await backendContactsService.fetchAllContacts('https://backend.test');

    expect(contact!.name).toBe('José');
  });

  it('removes an Arabic letter mark and tag characters from a name', async () => {
    authFetchMock.mockResolvedValueOnce(
      jsonResponse({ data: [rawContact({ name: 'Ali\u061Cce\u{E0041}' })], total: 1 }),
    );

    const [contact] = await backendContactsService.fetchAllContacts('https://backend.test');

    expect(contact!.name).toBe('Alice');
  });

  it('removes a joiner between Latin letters from a name', async () => {
    authFetchMock.mockResolvedValueOnce(jsonResponse({ data: [rawContact({ name: 'Al\u{200D}ice' })], total: 1 }));

    const [contact] = await backendContactsService.fetchAllContacts('https://backend.test');

    expect(contact!.name).toBe('Alice');
  });

  it('SP-30: a name wrapped in an RTL override and a zero-width space resolves and searches as the clean name', async () => {
    authFetchMock.mockResolvedValueOnce(jsonResponse({ data: [rawContact({ name: '\u202EAlice\u200B' })], total: 1 }));

    const contacts = await backendContactsService.fetchAllContacts('https://backend.test');
    const [contact] = contacts;
    expect(contact!.name).toBe('Alice');

    // A watch-only style account for the same address, named by its short address like a synced one.
    const account: AnyAccount = {
      id: 'alice',
      type: 'universal',
      accountId: contact!.accountId,
      name: toShortAddress(toAddress(contact!.accountId), 5),
      nameType: AccountNameType.GENERATED,
      walletId: 1,
      signingType: SigningType.WATCH_ONLY,
      cryptoType: CryptoType.SR25519,
      createdAt: 0,
    };

    const displayedName = accountService.resolveAccountName({
      accountId: account.accountId,
      accounts: [account],
      contacts,
      identities: {},
      chains: {},
    });
    expect(displayedName).toBe('Alice');

    const found = accountService.searchAccounts({
      accounts: [account],
      query: 'Alice',
      resolvedAccounts: [{ id: account.id, name: displayedName }],
      resolvedWallets: [],
      addressPrefix: 0,
    });
    expect(found).toEqual([account]);
  });
});
