import { performSearch } from '../search';

describe('shared/lib/utils/search', () => {
  it('should return same records on empty query', () => {
    const records = [{ data: 'test' }, { data: 'prefix test' }, { data: 'wrong' }];

    const result = performSearch({
      records,
      query: '',
      weights: { data: 1 },
    });

    expect(result).toBe(records);
  });

  it('should filter out records', () => {
    const records = [{ data: 'test' }, { data: 'prefix test' }, { data: 'wrong' }];

    const result = performSearch({
      records,
      query: 'test',
      weights: { data: 1 },
    });

    expect(result).toEqual([{ data: 'test' }, { data: 'prefix test' }]);
  });

  it('should sort records by weight', () => {
    const records = [
      { title: '', description: 'test' },
      { title: 'wrong', description: 'wrong' },
      { title: 'test', description: '' },
    ];

    const result = performSearch({
      records,
      query: 'test',
      weights: { title: 1, description: 0.5 },
    });

    expect(result).toEqual([
      { title: 'test', description: '' },
      { title: '', description: 'test' },
    ]);
  });

  it('should be case insensitive', () => {
    const records = [{ title: 'Test' }];

    const result = performSearch({
      records,
      query: 'test',
      weights: { title: 1 },
    });

    expect(result).toEqual(records);
  });

  it('should be case insensitive', () => {
    const records = [{ title: 'Test' }];

    const result = performSearch({
      records,
      query: 'tesT',
      weights: { title: 1 },
    });

    expect(result).toEqual(records);
  });

  it.each([
    ['in the record', 'Al\u{200D}ice', 'alice'],
    ['in the query', 'Alice', 'al\u{200D}ice'],
    [
      'typed in a Persian word that is stored without it',
      '\u{6A9}\u{627}\u{631}\u{647}\u{627}',
      '\u{6A9}\u{627}\u{631}\u{200C}\u{647}\u{627}',
    ],
  ])('should ignore an invisible character %s', (_, title, query) => {
    const records = [{ title }, { title: 'Bob' }];

    expect(performSearch({ records, query, weights: { title: 1 } })).toEqual([{ title }]);
  });

  it('should return all records for a query of invisible characters only', () => {
    const records = [{ title: 'Alice' }, { title: 'Bob' }];

    expect(performSearch({ records, query: '\u{200D}', weights: { title: 1 } })).toBe(records);
  });

  it('should not trim the query', () => {
    const records = [{ title: 'Alice' }, { title: 'Alice Bob' }];

    expect(performSearch({ records, query: 'alice ', weights: { title: 1 } })).toEqual([{ title: 'Alice Bob' }]);
  });

  it('should limit query length', () => {
    const records = [{ title: 'Test' }];

    const result = performSearch({
      records,
      query: 't',
      weights: { title: 1 },
      queryMinLength: 2,
    });

    expect(result).toEqual(records);
  });
});
