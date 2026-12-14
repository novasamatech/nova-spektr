import { type Contact } from '@/shared/core';
import { getNameComparisonKey, toAccountId } from '@/shared/lib/utils';

import { type AccountIdConflict, type DuplicateGroup, type DuplicateResolutions } from './types';
import { type ContactImport, contactsArraySchema } from './validation';

export const contactImportUtils = {
  parseJSON,
  findDuplicateAccountIds,
  applyDuplicateResolutions,
  detectAccountIdConflicts,
  resolveNameConflicts,
};

type ParseResult = { success: true; data: ContactImport[] } | { success: false };

async function parseJSON(file: File): Promise<ParseResult> {
  const content = await file.text();

  let data: unknown;
  try {
    data = JSON.parse(content);
  } catch {
    return { success: false };
  }

  if (!Array.isArray(data)) {
    return { success: false };
  }

  const result = contactsArraySchema.safeParse(data);
  if (!result.success) {
    return { success: false };
  }

  const parsed = result.data;

  const MAX_CONTACTS = 10000;
  if (parsed.length > MAX_CONTACTS) {
    return { success: false };
  }

  return { success: true, data: parsed.filter((contact) => contact.name.length > 0) };
}

function applyDuplicateResolutions(contacts: ContactImport[], resolutions: DuplicateResolutions): ContactImport[] {
  const nonDuplicates: ContactImport[] = [];
  const buckets = new Map<string, ContactImport[]>();

  for (const contact of contacts) {
    const accountId = toAccountId(contact.address);
    if (accountId in resolutions) {
      const bucket = buckets.get(accountId) ?? [];
      bucket.push(contact);
      buckets.set(accountId, bucket);
    } else {
      nonDuplicates.push(contact);
    }
  }

  const resolved: ContactImport[] = [];
  for (const [accountId, bucket] of buckets) {
    const chosenName = resolutions[accountId];
    if (chosenName === null || chosenName === undefined) continue;

    const match = bucket.find((c) => c.name === chosenName);
    if (match) resolved.push(match);
  }

  return [...nonDuplicates, ...resolved];
}

function findDuplicateAccountIds(contacts: ContactImport[]): DuplicateGroup[] {
  const groups = new Map<string, DuplicateGroup>();

  for (const contact of contacts) {
    const accountId = toAccountId(contact.address);
    const existing = groups.get(accountId);
    if (existing) {
      existing.names.push(contact.name);
    } else {
      groups.set(accountId, { accountId, address: contact.address, names: [contact.name] });
    }
  }

  return Array.from(groups.values()).filter((group) => group.names.length > 1);
}

function detectAccountIdConflicts(contacts: ContactImport[], existingContacts: Contact[]): AccountIdConflict[] {
  const conflicts: AccountIdConflict[] = [];

  for (const contact of contacts) {
    const accountId = toAccountId(contact.address);
    const existingContact = existingContacts.find((c) => c.accountId === accountId);

    if (existingContact) {
      conflicts.push({
        imported: { name: contact.name, address: contact.address, accountId },
        existing: {
          id: existingContact.id,
          name: existingContact.name,
          address: existingContact.address,
          accountId: existingContact.accountId,
        },
      });
    }
  }

  return conflicts;
}

function resolveNameConflicts(
  contacts: ContactImport[],
  existingContacts: Contact[],
): { name: string; address: string; accountId: string }[] {
  // Names are compared by key on both sides to prevent optical duplicates
  const existingAccountsByName = new Map<string, Set<string>>();
  for (const contact of existingContacts) {
    const nameKey = getNameComparisonKey(contact.name);
    const accountIds = existingAccountsByName.get(nameKey) ?? new Set();
    accountIds.add(contact.accountId);
    existingAccountsByName.set(nameKey, accountIds);
  }

  const usedNames = new Set<string>();
  // A taken suffix stays taken, so the next search for the same name starts after it
  const nextSuffixByName = new Map<string, number>();
  const resolved: { name: string; address: string; accountId: string }[] = [];

  const isNameTaken = (name: string): boolean => {
    const nameKey = getNameComparisonKey(name);

    return existingAccountsByName.has(nameKey) || usedNames.has(nameKey);
  };

  for (const contact of contacts) {
    const accountId = toAccountId(contact.address);
    const nameKey = getNameComparisonKey(contact.name);
    const accountsWithSameName = existingAccountsByName.get(nameKey);
    const isExistingNameTaken = accountsWithSameName !== undefined && !accountsWithSameName.has(accountId);

    let finalName = contact.name;

    if (isExistingNameTaken || usedNames.has(nameKey)) {
      let nameIndex = nextSuffixByName.get(nameKey) ?? 1;
      while (isNameTaken(`${contact.name} (${nameIndex})`)) {
        nameIndex++;
      }
      finalName = `${contact.name} (${nameIndex})`;
      nextSuffixByName.set(nameKey, nameIndex + 1);
    }

    usedNames.add(getNameComparisonKey(finalName));
    resolved.push({ name: finalName, address: contact.address, accountId });
  }

  return resolved;
}
