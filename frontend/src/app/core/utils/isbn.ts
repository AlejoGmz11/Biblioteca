/** «ISBN», «ISBN:», «ISBN-13:», «urn:isbn:»… al principio, como se copia de una contraportada o una web. */
const PREFIX = /^(?:urn:)?isbn(?:-1[03])?\s*:?\s*/i;
/** Espacios (también los de no separar) y las distintas rayas que aparecen al copiar un ISBN. */
const SEPARATORS = /[\s\p{Z}\p{Pd}−]/gu;

/**
 * Normaliza un ISBN igual que el servidor: un ISBN-10 o ISBN-13 con su dígito de control correcto,
 * sin guiones ni espacios y llevado a ISBN-13 (el ISBN-10 «0-306-40615-2» y el ISBN-13
 * «978-0-306-40615-7» son el mismo libro). Devuelve null si no es un ISBN.
 */
export function normalizeIsbn(raw: string | null | undefined): string | null {
  if (!raw) {
    return null;
  }
  const compact = raw.trim().replace(PREFIX, '').replace(SEPARATORS, '').toUpperCase();

  if (/^97[89][0-9]{10}$/.test(compact)) {
    return checkDigit13(compact) === Number(compact[12]) ? compact : null;
  }
  if (/^[0-9]{9}[0-9X]$/.test(compact) && hasValidCheckDigit10(compact)) {
    const body = '978' + compact.slice(0, 9);
    return body + checkDigit13(body);
  }
  return null;
}

/** Dígito de control de un ISBN-13 a partir de sus primeras doce cifras. */
function checkDigit13(digits: string): number {
  let sum = 0;
  for (let i = 0; i < 12; i++) {
    sum += Number(digits[i]) * (i % 2 === 0 ? 1 : 3);
  }
  return (10 - (sum % 10)) % 10;
}

/** En un ISBN-10 la suma ponderada, con la «X» valiendo 10, es múltiplo de 11. */
function hasValidCheckDigit10(digits: string): boolean {
  let sum = 0;
  for (let i = 0; i < 10; i++) {
    const value = digits[i] === 'X' ? 10 : Number(digits[i]);
    sum += value * (10 - i);
  }
  return sum % 11 === 0;
}
