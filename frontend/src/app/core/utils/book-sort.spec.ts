import { formatSort, parseSort, sortByField, toggleSort } from './book-sort';

describe('orden del listado', () => {
  it('starts each field in its usual direction', () => {
    expect(sortByField('title')).toEqual({ field: 'title', direction: 'asc' });
    expect(sortByField('rating')).toEqual({ field: 'rating', direction: 'desc' });
    expect(sortByField('finished')).toEqual({ field: 'finished', direction: 'desc' });
  });

  it('flips the direction of the active column and starts a new one in its own', () => {
    expect(toggleSort({ field: 'title', direction: 'asc' }, 'title')).toEqual({ field: 'title', direction: 'desc' });
    expect(toggleSort({ field: 'title', direction: 'desc' }, 'author')).toEqual({ field: 'author', direction: 'asc' });
  });

  it('writes and reads the form used by the API and the URL', () => {
    expect(formatSort({ field: 'pages', direction: 'asc' })).toBe('pages,asc');
    expect(parseSort('pages,asc')).toEqual({ field: 'pages', direction: 'asc' });
  });

  it('ignores anything that is not a known order', () => {
    for (const value of [null, '', 'title', 'title,up', 'password,asc', 'session.rating,desc']) {
      expect(parseSort(value)).withContext(String(value)).toBeNull();
    }
  });
});
