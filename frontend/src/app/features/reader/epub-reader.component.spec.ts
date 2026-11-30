import { dropStaleLocations, extractWord, locationsCacheKey } from './epub-reader.component';

describe('caché de localizaciones', () => {
  afterEach(() => localStorage.clear());

  it('changes the key when the file of a book is replaced', () => {
    expect(locationsCacheKey('1', 100)).not.toBe(locationsCacheKey('1', 200));
  });

  it('drops older versions of that book only', () => {
    const current = locationsCacheKey('1', 200);
    localStorage.setItem('mylibrary-epub-locations-1', 'sin versión');
    localStorage.setItem(locationsCacheKey('1', 100), 'anterior');
    localStorage.setItem(current, 'actual');
    localStorage.setItem(locationsCacheKey('12', 100), 'otro libro');

    dropStaleLocations(localStorage, '1', current);

    expect(localStorage.getItem('mylibrary-epub-locations-1')).toBeNull();
    expect(localStorage.getItem(locationsCacheKey('1', 100))).toBeNull();
    expect(localStorage.getItem(current)).toBe('actual');
    expect(localStorage.getItem(locationsCacheKey('12', 100))).toBe('otro libro');
  });
});

describe('extractWord', () => {
  it('trims the trailing space a double click selects on Windows', () => {
    expect(extractWord('faroles ')).toBe('faroles');
  });

  it('removes punctuation around the word', () => {
    expect(extractWord('«Hogwarts,»')).toBe('Hogwarts');
    expect(extractWord('—Hay')).toBe('Hay');
  });

  it('keeps accents, apostrophes and hyphens inside the word', () => {
    expect(extractWord('habían')).toBe('habían');
    expect(extractWord("d'Artagnan")).toBe("d'Artagnan");
    expect(extractWord('hispano-americano')).toBe('hispano-americano');
  });

  it('ignores anything that is not a single word', () => {
    expect(extractWord('')).toBeNull();
    expect(extractWord('   ')).toBeNull();
    expect(extractWord('dos palabras')).toBeNull();
    expect(extractWord('1234')).toBeNull();
    expect(extractWord('a'.repeat(61))).toBeNull();
  });
});
