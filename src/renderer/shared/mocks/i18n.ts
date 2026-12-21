import enLocale from '@/shared/i18n/locales/en.json';

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;

/**
 * Reads a dotted i18n key from the real en.json: the copy string, or whatever
 * else sits there (`undefined` for a missing key). `t()` is not typed against
 * the resources, so tests use this to fail on a key that has no copy.
 */
export const resolveLocaleKey = (key: string): unknown => {
  return key.split('.').reduce<unknown>((node, segment) => (isRecord(node) ? node[segment] : undefined), enLocale);
};

/**
 * A `t` for component tests: the English copy, or the raw key when en.json has
 * none (as i18next renders it).
 */
export const translateFromLocale = (key: string): string => {
  const copy = resolveLocaleKey(key);

  return typeof copy === 'string' ? copy : key;
};
