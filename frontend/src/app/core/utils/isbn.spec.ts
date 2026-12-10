import { normalizeIsbn } from './isbn';

describe('normalizeIsbn', () => {
  it('leaves a valid ISBN-13 as it is, without hyphens or spaces', () => {
    expect(normalizeIsbn('9780306406157')).toBe('9780306406157');
    expect(normalizeIsbn('978-0-306-40615-7')).toBe('9780306406157');
    expect(normalizeIsbn('978 0 306 40615 7')).toBe('9780306406157');
    expect(normalizeIsbn('  9791090636071\n')).toBe('9791090636071');
  });

  it('turns an ISBN-10 into the ISBN-13 of the same book', () => {
    expect(normalizeIsbn('0306406152')).toBe('9780306406157');
    expect(normalizeIsbn('0-306-40615-2')).toBe('9780306406157');
    expect(normalizeIsbn('843760494X')).toBe('9788437604947');
    expect(normalizeIsbn('84-376-0494-x')).toBe('9788437604947');
    expect(normalizeIsbn('080442957X')).toBe('9780804429573');
  });

  it('drops the prefixes that come with a copied ISBN', () => {
    expect(normalizeIsbn('ISBN 978-0-306-40615-7')).toBe('9780306406157');
    expect(normalizeIsbn('ISBN-13: 978 0 306 40615 7')).toBe('9780306406157');
    expect(normalizeIsbn('isbn:0306406152')).toBe('9780306406157');
    expect(normalizeIsbn('urn:isbn:978-0-306-40615-7')).toBe('9780306406157');
  });

  it('accepts the dashes and spaces that come from the web', () => {
    expect(normalizeIsbn('978–0–306–40615–7')).toBe('9780306406157');
    expect(normalizeIsbn('978−0306406157')).toBe('9780306406157');
    expect(normalizeIsbn('978 0306406157')).toBe('9780306406157');
  });

  it('rejects what is not an ISBN', () => {
    for (const bad of [
      '', '   ', 'abc', '123',
      '9780306406158', // dígito de control equivocado
      '0306406153',
      '978030640615', // doce cifras
      '97803064061570', // catorce
      '978030640615X', // la X solo vale al final de un ISBN-10
      '03064X6152',
      '9770306406152', // el ISBN-13 empieza por 978 o 979
      '9780306406157 y más'
    ]) {
      expect(normalizeIsbn(bad)).withContext(bad).toBeNull();
    }
    expect(normalizeIsbn(null)).toBeNull();
    expect(normalizeIsbn(undefined)).toBeNull();
  });
});
