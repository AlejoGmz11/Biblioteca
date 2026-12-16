import { BLOCK_BREAK, excerptAround, findAll, normalize, normalizeQuery } from './search-text';

const text = (raw: string) => normalize(raw).text;

describe('normalize', () => {
  it('ignores case and accents', () => {
    expect(text('Canción CANCIÓN cancion')).toBe('cancion cancion cancion');
    expect(text('Él habló, pingüino, ÁÉÍÓÚ, Çedilla')).toBe('el hablo, pinguino, aeiou, cedilla');
  });

  it('keeps the ñ, whichever way it is written', () => {
    const composed = 'año';
    const decomposed = 'año';
    expect(text(composed)).toBe('año');
    expect(text(decomposed)).toBe('año');
    expect(text('AÑO')).toBe('año');
    expect(text('año')).not.toBe(text('ano'));
  });

  it('splits ligatures', () => {
    expect(text('ﬁnal ﬂuir oﬃce ﬀ ﬆ')).toBe('final fluir office ff st');
  });

  it('drops soft hyphens and zero-width characters', () => {
    expect(text('bi­blio​teca﻿')).toBe('biblioteca');
  });

  it('collapses every kind of space, non-breaking ones included', () => {
    expect(text('a  b\t\nc d e f')).toBe('a b c d e f');
  });

  it('brings typographic quotes and hyphens to the keyboard ones', () => {
    expect(text('don’t “quote” «cita» a‐b a‑b')).toBe('don\'t "quote" "cita" a-b a-b');
  });

  it('keeps a block break from being swallowed by the spaces around it', () => {
    expect(text('fin. ' + BLOCK_BREAK + ' Inicio')).toBe('fin. ' + BLOCK_BREAK + ' inicio');
  });

  it('remembers where each letter came from, to mark the exact place', () => {
    const raw = 'La  CANCIÓN';
    const normalized = normalize(raw);

    expect(normalized.text).toBe('la cancion');
    // El espacio doble cuenta como uno solo, pero marca los dos
    expect([normalized.starts[2], normalized.ends[2]]).toEqual([2, 4]);
    // La «Ó» es una sola letra del original
    const o = normalized.text.indexOf('o');
    expect([normalized.starts[o], normalized.ends[o]]).toEqual([9, 10]);
  });

  it('maps a ligature and a decomposed letter to the whole original unit', () => {
    const raw = 'ﬁn año';
    const normalized = normalize(raw);

    expect(normalized.text).toBe('fin año');
    expect([normalized.starts[0], normalized.ends[0]]).toEqual([0, 1]);   // «f» de «ﬁ»
    expect([normalized.starts[1], normalized.ends[1]]).toEqual([0, 1]);   // «i» de «ﬁ»
    const n = normalized.text.indexOf('ñ');
    expect([normalized.starts[n], normalized.ends[n]]).toEqual([4, 6]);   // «n» + tilde
  });

  it('copes with astral characters and stray marks', () => {
    expect(text('hola 😀 mundo')).toBe('hola 😀 mundo');
    expect(text('́a')).toBe('a');
  });
});

describe('normalizeQuery', () => {
  it('normalizes and trims', () => {
    expect(normalizeQuery('  CANCIÓN ')).toBe('cancion');
    expect(normalizeQuery('El  AÑO')).toBe('el año');
  });

  it('needs at least two letters', () => {
    expect(normalizeQuery('')).toBe('');
    expect(normalizeQuery('   ')).toBe('');
    expect(normalizeQuery('a')).toBe('');
    expect(normalizeQuery(' ñ ')).toBe('');
    expect(normalizeQuery('a b')).toBe('a b');
    expect(normalizeQuery('él')).toBe('el');
  });

  it('ignores the block marker', () => {
    expect(normalizeQuery('fin' + BLOCK_BREAK + 'inicio')).toBe('fin inicio');
  });
});

describe('findAll', () => {
  it('finds "cancion" in "canción", and the other way round', () => {
    const haystack = normalize('Una Canción de cuna y otra cancion.');

    expect(findAll(haystack, normalizeQuery('cancion')).map((m) => m.from)).toEqual([4, 27]);
    expect(findAll(normalize('cancion'), normalizeQuery('CANCIÓN'))).toHaveSize(1);
  });

  it('does not take "año" for "ano" or the reverse', () => {
    expect(findAll(normalize('un año largo'), 'ano')).toHaveSize(0);
    expect(findAll(normalize('el ano'), normalizeQuery('año'))).toHaveSize(0);
    expect(findAll(normalize('un año largo'), 'año')).toHaveSize(1);
  });

  it('marks the original range, accents and all', () => {
    const raw = 'Una Canción de cuna';
    const [match] = findAll(normalize(raw), 'cancion');

    expect(raw.slice(match.from, match.to)).toBe('Canción');
  });

  it('crosses inline text but never a block break', () => {
    // «can» + «ción» vienen de dos nodos de texto seguidos: se unen
    expect(findAll(normalize('la can' + 'ción'), 'cancion')).toHaveSize(1);
    expect(findAll(normalize('el fin' + BLOCK_BREAK + 'inicio'), 'fininicio')).toHaveSize(0);
    expect(findAll(normalize('el fin' + BLOCK_BREAK + 'inicio'), 'fin inicio')).toHaveSize(0);
  });

  it('matches a phrase across spaces of any kind', () => {
    const raw = 'la  biblioteca\nguardaba silencio';
    const [match] = findAll(normalize(raw), 'biblioteca guardaba silencio');

    expect(raw.slice(match.from, match.to)).toBe('biblioteca\nguardaba silencio');
  });

  it('skips a soft hyphen in the middle of a word and marks the whole word', () => {
    const raw = 'una biblio­teca grande';
    const [match] = findAll(normalize(raw), 'biblioteca');

    expect(raw.slice(match.from, match.to)).toBe('biblio­teca');
  });

  it('does not overlap and can be capped', () => {
    expect(findAll(normalize('aaaa'), 'aa')).toHaveSize(2);
    expect(findAll(normalize('ab ab ab ab'), 'ab', 3)).toHaveSize(3);
    expect(findAll(normalize('ab'), '')).toHaveSize(0);
  });
});

describe('excerptAround', () => {
  const raw = 'La biblioteca guardaba silencio mientras la tarde avanzaba entre los estantes y el polvo.';

  it('gives the text around the match, from the original', () => {
    const from = raw.indexOf('tarde');
    const excerpt = excerptAround(raw, from, from + 'tarde'.length, 20);

    expect(excerpt.match).toBe('tarde');
    expect(excerpt.before.startsWith('…')).toBeTrue();
    expect(excerpt.before.endsWith('la ')).toBeTrue();
    expect(excerpt.after.startsWith(' avanzaba')).toBeTrue();
    expect(excerpt.after.endsWith('…')).toBeTrue();
  });

  it('does not add an ellipsis where the paragraph begins or ends', () => {
    const excerpt = excerptAround('Silencio total.', 0, 8);

    expect(excerpt).toEqual({ before: '', match: 'Silencio', after: ' total.' });
  });

  it('stops at the edge of the paragraph', () => {
    const joined = 'Primer párrafo.' + BLOCK_BREAK + 'El silencio llegó.' + BLOCK_BREAK + 'Otro más.';
    const from = joined.indexOf('silencio');
    const excerpt = excerptAround(joined, from, from + 'silencio'.length);

    expect(excerpt.before).toBe('El ');
    expect(excerpt.after).toBe(' llegó.');
  });

  it('collapses spaces and drops what cannot be seen', () => {
    const messy = 'a  b\n\nbiblio­teca   c';
    const from = messy.indexOf('biblio');
    const excerpt = excerptAround(messy, from, from + 'biblio­teca'.length);

    expect(excerpt).toEqual({ before: 'a b ', match: 'biblioteca', after: ' c' });
  });
});
