/**
 * Texto para buscar dentro de un libro. Se compara sin tildes ni mayúsculas, con las ligaduras
 * («ﬁ») separadas, sin guiones blandos y con los espacios juntos; **la ñ se conserva**, así que
 * «año» no encuentra «ano». De cada carácter del texto comparable se guarda dónde empieza y acaba
 * en el original, para marcar el lugar exacto de lo que se encontró.
 */

/**
 * Separa un bloque (párrafo, título…) del siguiente. Ninguna consulta la contiene, así que una
 * coincidencia nunca cruza de un párrafo a otro.
 */
export const BLOCK_BREAK = '\u0001';

/** Letras mínimas de una consulta: con menos, casi todo el libro coincide. */
export const MIN_QUERY_LENGTH = 2;

export interface NormalizedText {
  /** El texto para comparar. */
  text: string;
  /** Para cada unidad de `text`, dónde empieza esa letra en el original. */
  starts: number[];
  /** Y dónde acaba (sin incluir). */
  ends: number[];
}

export interface TextMatch {
  /** Posición en el original, desde la que se marca. */
  from: number;
  /** Y hasta la que se marca (sin incluir). */
  to: number;
}

/** Guion blando, espacios de ancho cero, unión de palabras y marca de orden de bytes: no se ven. */
const INVISIBLE = /^[­​-‍⁠﻿]$/;
const WHITESPACE = /^\s$/u;
const MARK = /^\p{M}$/u;
/** Una letra con sus marcas (tilde, diéresis…), o marcas sueltas al principio del texto. */
const UNIT = /\P{M}\p{M}*|\p{M}+/gu;

/** Comillas y guiones tipográficos a sus formas de teclado, para que se encuentren al escribirlos. */
const PUNCTUATION: Record<string, string> = {
  '‘': "'", '’': "'", '‛': "'", 'ʼ': "'",
  '“': '"', '”': '"', '„': '"', '«': '"', '»': '"',
  '‐': '-', '‑': '-'
};

function fold(char: string): string {
  return PUNCTUATION[char] ?? char.toLowerCase();
}

/** Lo que queda de una letra con sus marcas: sin tilde, salvo la de la ñ. */
function foldUnit(unit: string): string {
  // NFKD separa letra y marcas y deshace las ligaduras y otras formas de compatibilidad («ﬁ» → «fi»)
  const chars = Array.from(unit.normalize('NFKD'));
  let result = '';
  for (let i = 0; i < chars.length; i++) {
    if (MARK.test(chars[i])) continue;
    let tilde = false;
    for (let j = i + 1; j < chars.length && MARK.test(chars[j]); j++) {
      if (chars[j] === '̃') tilde = true;
    }
    result += tilde && (chars[i] === 'n' || chars[i] === 'N') ? 'ñ' : fold(chars[i]);
  }
  return result;
}

/** Deja el texto como se compara y recuerda de dónde viene cada letra. */
export function normalize(raw: string): NormalizedText {
  let text = '';
  const starts: number[] = [];
  const ends: number[] = [];
  let lastWasSpace = false;

  const push = (value: string, start: number, end: number) => {
    text += value;
    for (let i = 0; i < value.length; i++) {
      starts.push(start);
      ends.push(end);
    }
  };

  for (const match of raw.matchAll(UNIT)) {
    const unit = match[0];
    const start = match.index;
    const end = start + unit.length;

    if (INVISIBLE.test(unit[0])) continue;
    if (unit === BLOCK_BREAK) {
      push(BLOCK_BREAK, start, end);
      lastWasSpace = false;
    } else if (WHITESPACE.test(unit[0])) {
      if (lastWasSpace) {
        ends[ends.length - 1] = end;
      } else {
        push(' ', start, end);
        lastWasSpace = true;
      }
    } else {
      push(foldUnit(unit), start, end);
      lastWasSpace = false;
    }
  }
  return { text, starts, ends };
}

/** La consulta como se compara. Vacía si no tiene letras suficientes para buscar. */
export function normalizeQuery(query: string): string {
  const text = normalize(query.replaceAll(BLOCK_BREAK, ' ')).text.trim();
  return Array.from(text.replace(/\s/g, '')).length >= MIN_QUERY_LENGTH ? text : '';
}

/** Todas las coincidencias de `needle` (ya normalizada), sin solaparse, con su lugar en el original. */
export function findAll(haystack: NormalizedText, needle: string, max = Number.POSITIVE_INFINITY): TextMatch[] {
  const matches: TextMatch[] = [];
  if (!needle) return matches;
  let at = haystack.text.indexOf(needle);
  while (at !== -1 && matches.length < max) {
    matches.push({ from: haystack.starts[at], to: haystack.ends[at + needle.length - 1] });
    at = haystack.text.indexOf(needle, at + needle.length);
  }
  return matches;
}

export interface Excerpt {
  before: string;
  match: string;
  after: string;
}

const EXCERPT_RADIUS = 48;
const INVISIBLE_GLOBAL = /[­​-‍⁠﻿]/g;

function clean(text: string): string {
  return text.replace(INVISIBLE_GLOBAL, '').replace(/\s+/g, ' ');
}

/**
 * El pasaje de alrededor de una coincidencia, del original: sin pasar al párrafo de al lado y
 * cortando por una palabra entera, con «…» donde falta texto.
 */
export function excerptAround(raw: string, from: number, to: number, radius = EXCERPT_RADIUS): Excerpt {
  const blockStart = raw.lastIndexOf(BLOCK_BREAK, from) + 1;
  const nextBreak = raw.indexOf(BLOCK_BREAK, to);
  const blockEnd = nextBreak === -1 ? raw.length : nextBreak;
  const cutBefore = from - radius > blockStart;
  const cutAfter = to + radius < blockEnd;

  let before = clean(raw.slice(cutBefore ? from - radius : blockStart, from));
  if (cutBefore) {
    // Se descarta la palabra que quedó partida
    const space = before.indexOf(' ');
    before = '…' + (space === -1 ? '' : before.slice(space + 1));
  } else {
    before = before.replace(/^ /, '');
  }

  let after = clean(raw.slice(to, cutAfter ? to + radius : blockEnd));
  if (cutAfter) {
    const space = after.lastIndexOf(' ');
    after = (space === -1 ? '' : after.slice(0, space)) + '…';
  } else {
    after = after.replace(/ $/, '');
  }
  return { before, match: clean(raw.slice(from, to)), after };
}
