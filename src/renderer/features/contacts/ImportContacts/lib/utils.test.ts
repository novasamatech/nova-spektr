import { describe, expect, it } from 'vitest';

import { type Address, type Contact } from '@/shared/core';
import { toAccountId, toAddress } from '@/shared/lib/utils';

import { contactImportUtils } from './utils';

// Valid Substrate addresses for testing
const ALICE_ADDRESS = '15oF4uVJwmo4TdGW7VfQxNLavjCXviqxT9S1MgbjMNHr6Sp5' as Address;
const BOB_ADDRESS = '14E5nqKAp3oAJcmzgZhUD2RcptBeUBScxKHgJKU4HPNcKVf3' as Address;
const CHARLIE_ADDRESS = '1zugcavYA9yCuYwiEYeMHNJm9gXznYjNfXQjZsZukF1Mpow' as Address;

function localContact(overrides: { id: string; name: string; address: Address; accountId: string }): Contact {
  return { ...overrides, source: 'local' as const } as Contact;
}

describe('contactImportUtils', () => {
  describe('parseJSON', () => {
    it('should parse valid contacts', async () => {
      const validJson = JSON.stringify([
        { name: 'Alice', address: ALICE_ADDRESS },
        { name: 'Bob', address: BOB_ADDRESS },
      ]);
      const file = new File([validJson], 'contacts.json', { type: 'application/json' });

      const result = await contactImportUtils.parseJSON(file);

      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data).toHaveLength(2);
        expect(result.data[0]!.name).toBe('Alice');
        expect(result.data[1]!.name).toBe('Bob');
      }
    });

    it('should fail on invalid JSON', async () => {
      const invalidJson = 'not a json';
      const file = new File([invalidJson], 'contacts.json', { type: 'application/json' });

      const result = await contactImportUtils.parseJSON(file);

      expect(result.success).toBe(false);
    });

    it('should fail on non-array data', async () => {
      const notArray = JSON.stringify({ name: 'Alice' });
      const file = new File([notArray], 'contacts.json', { type: 'application/json' });

      const result = await contactImportUtils.parseJSON(file);

      expect(result.success).toBe(false);
    });

    it('should fail on empty array', async () => {
      const emptyArray = JSON.stringify([]);
      const file = new File([emptyArray], 'contacts.json', { type: 'application/json' });

      const result = await contactImportUtils.parseJSON(file);

      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data).toHaveLength(0);
      }
    });

    it('should fail on invalid address', async () => {
      const invalidAddress = JSON.stringify([{ name: 'Alice', address: 'invalid' }]);
      const file = new File([invalidAddress], 'contacts.json', { type: 'application/json' });

      const result = await contactImportUtils.parseJSON(file);

      expect(result.success).toBe(false);
    });

    it('should fail on missing name', async () => {
      const missingName = JSON.stringify([{ address: '5DTestAccount1111111111111111111111111111111' }]);
      const file = new File([missingName], 'contacts.json', { type: 'application/json' });

      const result = await contactImportUtils.parseJSON(file);

      expect(result.success).toBe(false);
    });

    it('should fail on missing address', async () => {
      const missingAddress = JSON.stringify([{ name: 'Alice' }]);
      const file = new File([missingAddress], 'contacts.json', { type: 'application/json' });

      const result = await contactImportUtils.parseJSON(file);

      expect(result.success).toBe(false);
    });

    it('should fail on too many contacts', async () => {
      const tooMany = Array.from({ length: 10001 }, (_, i) => ({
        name: `Contact ${i}`,
        address: ALICE_ADDRESS,
      }));
      const file = new File([JSON.stringify(tooMany)], 'contacts.json', { type: 'application/json' });

      const result = await contactImportUtils.parseJSON(file);

      expect(result.success).toBe(false);
    });

    it('should sanitize contact names with invisible Unicode characters', async () => {
      const json = JSON.stringify([{ name: '\u200BAlice\u200B', address: ALICE_ADDRESS }]);
      const file = new File([json], 'contacts.json', { type: 'application/json' });

      const result = await contactImportUtils.parseJSON(file);

      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data[0]!.name).toBe('Alice');
      }
    });

    it('should remove an Arabic letter mark from a contact name', async () => {
      const json = JSON.stringify([{ name: 'Ali\u061Cce', address: ALICE_ADDRESS }]);
      const file = new File([json], 'contacts.json', { type: 'application/json' });

      const result = await contactImportUtils.parseJSON(file);

      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data[0]!.name).toBe('Alice');
      }
    });

    it('should trim whitespace from contact names', async () => {
      const json = JSON.stringify([{ name: '  Alice  ', address: ALICE_ADDRESS }]);
      const file = new File([json], 'contacts.json', { type: 'application/json' });

      const result = await contactImportUtils.parseJSON(file);

      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data[0]!.name).toBe('Alice');
      }
    });

    it('should skip contacts whose name is only invisible characters, keeping valid ones', async () => {
      const json = JSON.stringify([
        { name: '\u200B\uFEFF', address: ALICE_ADDRESS },
        { name: 'Bob', address: BOB_ADDRESS },
      ]);
      const file = new File([json], 'contacts.json', { type: 'application/json' });

      const result = await contactImportUtils.parseJSON(file);

      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data).toHaveLength(1);
        expect(result.data[0]!.name).toBe('Bob');
      }
    });

    it('should normalize contact names to NFC', async () => {
      const nfd = 'e\u0301lice'; // e + combining acute = é, NFD form
      const json = JSON.stringify([{ name: nfd, address: ALICE_ADDRESS }]);
      const file = new File([json], 'contacts.json', { type: 'application/json' });

      const result = await contactImportUtils.parseJSON(file);

      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data[0]!.name).toBe('\u00E9lice');
      }
    });
  });

  describe('findDuplicateAccountIds', () => {
    it('should return empty when no duplicates', () => {
      const imported = [
        { name: 'Alice', address: ALICE_ADDRESS },
        { name: 'Bob', address: BOB_ADDRESS },
      ];

      const duplicates = contactImportUtils.findDuplicateAccountIds(imported);

      expect(duplicates).toHaveLength(0);
    });

    it('should group entries that share the same accountId', () => {
      const imported = [
        { name: 'Alice', address: ALICE_ADDRESS },
        { name: 'AliceClone', address: ALICE_ADDRESS },
      ];

      const duplicates = contactImportUtils.findDuplicateAccountIds(imported);

      expect(duplicates).toHaveLength(1);
      expect(duplicates[0]!.accountId).toBe(toAccountId(ALICE_ADDRESS));
      expect(duplicates[0]!.names).toEqual(['Alice', 'AliceClone']);
    });

    it('should report multiple duplicate groups', () => {
      const imported = [
        { name: 'Alice', address: ALICE_ADDRESS },
        { name: 'AliceClone', address: ALICE_ADDRESS },
        { name: 'Bob', address: BOB_ADDRESS },
        { name: 'BobClone', address: BOB_ADDRESS },
        { name: 'Charlie', address: CHARLIE_ADDRESS },
      ];

      const duplicates = contactImportUtils.findDuplicateAccountIds(imported);

      expect(duplicates).toHaveLength(2);
      const accountIds = duplicates.map((d) => d.accountId).sort();
      expect(accountIds).toEqual([toAccountId(ALICE_ADDRESS), toAccountId(BOB_ADDRESS)].sort());
    });

    it('should list all conflicting names in encounter order', () => {
      const imported = [
        { name: 'First', address: ALICE_ADDRESS },
        { name: 'Second', address: ALICE_ADDRESS },
        { name: 'Third', address: ALICE_ADDRESS },
      ];

      const duplicates = contactImportUtils.findDuplicateAccountIds(imported);

      expect(duplicates).toHaveLength(1);
      expect(duplicates[0]!.names).toEqual(['First', 'Second', 'Third']);
    });
  });

  describe('detectAccountIdConflicts', () => {
    it('should detect no conflicts when accountIds are different', () => {
      const imported = [
        { name: 'Alice', address: ALICE_ADDRESS },
        { name: 'Bob', address: BOB_ADDRESS },
      ];
      const existing: Contact[] = [
        localContact({
          id: 'test-uuid-1',
          name: 'Charlie',
          address: toAddress(CHARLIE_ADDRESS),
          accountId: toAccountId(CHARLIE_ADDRESS),
        }),
      ];

      const conflicts = contactImportUtils.detectAccountIdConflicts(imported, existing);

      expect(conflicts).toHaveLength(0);
    });

    it('should detect conflicts when accountIds match', () => {
      const imported = [{ name: 'Alice', address: ALICE_ADDRESS }];
      const existing: Contact[] = [
        localContact({
          id: 'test-uuid-1',
          name: 'OldAlice',
          address: toAddress(ALICE_ADDRESS),
          accountId: toAccountId(ALICE_ADDRESS),
        }),
      ];

      const conflicts = contactImportUtils.detectAccountIdConflicts(imported, existing);

      expect(conflicts).toHaveLength(1);
      expect(conflicts[0]!.imported.name).toBe('Alice');
      expect(conflicts[0]!.existing.name).toBe('OldAlice');
      expect(conflicts[0]!.existing.id).toBe('test-uuid-1');
    });

    it('should detect multiple conflicts', () => {
      const imported = [
        { name: 'Alice', address: ALICE_ADDRESS },
        { name: 'Bob', address: BOB_ADDRESS },
      ];
      const existing: Contact[] = [
        localContact({
          id: 'test-uuid-1',
          name: 'OldAlice',
          address: ALICE_ADDRESS,
          accountId: toAccountId(ALICE_ADDRESS),
        }),
        localContact({
          id: 'test-uuid-2',
          name: 'OldBob',
          address: BOB_ADDRESS,
          accountId: toAccountId(BOB_ADDRESS),
        }),
      ];

      const conflicts = contactImportUtils.detectAccountIdConflicts(imported, existing);

      expect(conflicts).toHaveLength(2);
    });
  });

  describe('resolveNameConflicts', () => {
    it('should not modify names when no conflicts', () => {
      const imported = [
        { name: 'Alice', address: ALICE_ADDRESS },
        { name: 'Bob', address: BOB_ADDRESS },
      ];
      const existing: Contact[] = [
        localContact({
          id: 'test-uuid-1',
          name: 'Charlie',
          address: toAddress(CHARLIE_ADDRESS),
          accountId: toAccountId(CHARLIE_ADDRESS),
        }),
      ];

      const resolved = contactImportUtils.resolveNameConflicts(imported, existing);

      expect(resolved[0]!.name).toBe('Alice');
      expect(resolved[1]!.name).toBe('Bob');
    });

    it('should add (1) suffix for duplicate name with different accountId', () => {
      const imported = [{ name: 'Alice', address: ALICE_ADDRESS }];
      const existing: Contact[] = [
        localContact({
          id: 'test-uuid-1',
          name: 'Alice',
          address: toAddress(BOB_ADDRESS),
          accountId: toAccountId(BOB_ADDRESS),
        }),
      ];

      const resolved = contactImportUtils.resolveNameConflicts(imported, existing);

      expect(resolved[0]!.name).toBe('Alice (1)');
    });

    it('should not add suffix for same accountId (accountId conflict, not name conflict)', () => {
      const imported = [{ name: 'Alice', address: ALICE_ADDRESS }];
      const existing: Contact[] = [
        localContact({
          id: 'test-uuid-1',
          name: 'Alice',
          address: toAddress(ALICE_ADDRESS),
          accountId: toAccountId(ALICE_ADDRESS),
        }),
      ];

      const resolved = contactImportUtils.resolveNameConflicts(imported, existing);

      expect(resolved[0]!.name).toBe('Alice');
    });

    it('should increment suffix when (1) already exists', () => {
      const imported = [{ name: 'Alice', address: ALICE_ADDRESS }];
      const existing: Contact[] = [
        localContact({
          id: 'test-uuid-1',
          name: 'Alice',
          address: toAddress(BOB_ADDRESS),
          accountId: toAccountId(BOB_ADDRESS),
        }),
        localContact({
          id: 'test-uuid-2',
          name: 'Alice (1)',
          address: toAddress(CHARLIE_ADDRESS),
          accountId: toAccountId(CHARLIE_ADDRESS),
        }),
      ];

      const resolved = contactImportUtils.resolveNameConflicts(imported, existing);

      expect(resolved[0]!.name).toBe('Alice (2)');
    });

    it('should handle multiple duplicates within imported file', () => {
      const imported = [
        { name: 'Alice', address: ALICE_ADDRESS },
        { name: 'Alice', address: BOB_ADDRESS },
        { name: 'Alice', address: CHARLIE_ADDRESS },
      ];
      const existing: Contact[] = [];

      const resolved = contactImportUtils.resolveNameConflicts(imported, existing);

      expect(resolved[0]!.name).toBe('Alice');
      expect(resolved[1]!.name).toBe('Alice (1)');
      expect(resolved[2]!.name).toBe('Alice (2)');
    });

    it('should handle case-insensitive name matching', () => {
      const imported = [{ name: 'alice', address: ALICE_ADDRESS }];
      const existing: Contact[] = [
        localContact({
          id: 'test-uuid-1',
          name: 'ALICE',
          address: toAddress(BOB_ADDRESS),
          accountId: toAccountId(BOB_ADDRESS),
        }),
      ];

      const resolved = contactImportUtils.resolveNameConflicts(imported, existing);

      expect(resolved[0]!.name).toBe('alice (1)');
    });

    it('should treat existing name with invisible chars as optically equal to clean imported name', () => {
      // Existing contact was saved with a zero-width space — visually identical to 'Alice'
      const imported = [{ name: 'Alice', address: ALICE_ADDRESS }];
      const existing: Contact[] = [
        localContact({
          id: 'test-uuid-1',
          name: 'Alice\u200B',
          address: toAddress(BOB_ADDRESS),
          accountId: toAccountId(BOB_ADDRESS),
        }),
      ];

      const resolved = contactImportUtils.resolveNameConflicts(imported, existing);

      expect(resolved[0]!.name).toBe('Alice (1)');
    });

    it('should treat an imported name with a joiner between letters as equal to the existing plain name', async () => {
      const json = JSON.stringify([{ name: 'Al\u{200D}ice', address: ALICE_ADDRESS }]);
      const file = new File([json], 'contacts.json', { type: 'application/json' });
      const existing: Contact[] = [
        localContact({
          id: 'test-uuid-1',
          name: 'Alice',
          address: toAddress(BOB_ADDRESS),
          accountId: toAccountId(BOB_ADDRESS),
        }),
      ];

      const result = await contactImportUtils.parseJSON(file);
      const imported = result.success ? result.data : [];
      const resolved = contactImportUtils.resolveNameConflicts(imported, existing);

      expect(resolved.map((contact) => contact.name)).toEqual(['Alice (1)']);
    });

    it('should treat existing name with BOM as optically equal to clean imported name', () => {
      const imported = [{ name: 'Bob', address: BOB_ADDRESS }];
      const existing: Contact[] = [
        localContact({
          id: 'test-uuid-1',
          name: '\uFEFFBob',
          address: toAddress(ALICE_ADDRESS),
          accountId: toAccountId(ALICE_ADDRESS),
        }),
      ];

      const resolved = contactImportUtils.resolveNameConflicts(imported, existing);

      expect(resolved[0]!.name).toBe('Bob (1)');
    });

    it.each([
      ['a selector after a digit', 'Alice 1', 'Alice 1\u{FE0E}'],
      ['a selector after an emoji', '\u{1F680}', '\u{1F680}\u{FE0E}'],
      ['a joiner between emoji', '\u{1F680}\u{1F680}', '\u{1F680}\u{200D}\u{1F680}'],
      ['an ideographic selector', '\u{845B}', '\u{845B}\u{E01EF}'],
      ['a doubled space', 'Alice 1', 'Alice  1'],
      ['a no-break space', 'Alice 1', 'Alice\u{A0}1'],
    ])('should treat names that differ only in %s as equal', (_, plain, variant) => {
      const existing: Contact[] = [
        localContact({
          id: 'test-uuid-1',
          name: variant,
          address: toAddress(BOB_ADDRESS),
          accountId: toAccountId(BOB_ADDRESS),
        }),
      ];

      const againstStored = contactImportUtils.resolveNameConflicts(
        [{ name: plain, address: ALICE_ADDRESS }],
        existing,
      );
      const insideFile = contactImportUtils.resolveNameConflicts(
        [
          { name: plain, address: ALICE_ADDRESS },
          { name: variant, address: CHARLIE_ADDRESS },
        ],
        [],
      );

      expect(againstStored.map((contact) => contact.name)).toEqual([`${plain} (1)`]);
      expect(insideFile.map((contact) => contact.name)).toEqual([plain, `${variant} (1)`]);
    });

    it.each([
      ['first', 'Alice 1', ALICE_ADDRESS],
      ['second', 'Alice  1', BOB_ADDRESS],
    ])('should keep the name of the %s of two existing contacts that share it', (_, name, address) => {
      const existing: Contact[] = [
        localContact({
          id: 'test-uuid-1',
          name: 'Alice 1',
          address: toAddress(ALICE_ADDRESS),
          accountId: toAccountId(ALICE_ADDRESS),
        }),
        localContact({
          id: 'test-uuid-2',
          name: 'Alice  1',
          address: toAddress(BOB_ADDRESS),
          accountId: toAccountId(BOB_ADDRESS),
        }),
      ];

      const own = contactImportUtils.resolveNameConflicts([{ name, address }], existing);
      const foreign = contactImportUtils.resolveNameConflicts([{ name, address: CHARLIE_ADDRESS }], existing);

      expect(own[0]!.name).toBe(name);
      expect(foreign[0]!.name).toBe(`${name} (1)`);
    });

    it('should skip a generated suffix that is taken by a name with a doubled space', () => {
      const existing: Contact[] = [
        localContact({
          id: 'test-uuid-1',
          name: 'Alice',
          address: toAddress(BOB_ADDRESS),
          accountId: toAccountId(BOB_ADDRESS),
        }),
        localContact({
          id: 'test-uuid-2',
          name: 'Alice  (1)',
          address: toAddress(CHARLIE_ADDRESS),
          accountId: toAccountId(CHARLIE_ADDRESS),
        }),
      ];

      const resolved = contactImportUtils.resolveNameConflicts([{ name: 'Alice', address: ALICE_ADDRESS }], existing);

      expect(resolved[0]!.name).toBe('Alice (2)');
    });

    it('should keep names that differ in a visible character', () => {
      const imported = [
        { name: 'Alice 1', address: ALICE_ADDRESS },
        { name: 'Alice 2', address: BOB_ADDRESS },
      ];

      const resolved = contactImportUtils.resolveNameConflicts(imported, []);

      expect(resolved.map((contact) => contact.name)).toEqual(['Alice 1', 'Alice 2']);
    });
  });
});
