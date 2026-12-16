import { excerptAround, findAll, normalize } from '../../core/utils/search-text';
import { SearchHit, SearchSummary } from './book-search';

/** Un trozo de texto de una página tal como lo entrega pdf.js. */
export interface PdfTextItem {
  str: string;
  /** Termina el renglón. */
  hasEOL?: boolean;
}

export interface SearchablePdf {
  numPages: number;
  /** Los trozos de texto de una página, en el orden en que pdf.js los pinta en su capa de texto. */
  textOf(page: number): Promise<PdfTextItem[]>;
}

export interface PageText {
  raw: string;
  /** Dónde empieza y acaba cada trozo dentro de `raw`. */
  segments: { item: number; start: number; end: number }[];
}

/** La parte de un trozo de texto que ocupa una coincidencia, para marcarla en la capa de texto. */
export interface ItemRange {
  item: number;
  from: number;
  to: number;
}

const LINE_END_HYPHEN = /\p{L}[-‐‑]$/u;
const SOFT_HYPHEN = '­';
const ZERO_WIDTH_SPACE = '​';

/**
 * El texto de la página con los trozos uno tras otro. Cada fin de renglón es un espacio, salvo un
 * guion que parte una palabra («pala-» / «bra»): ahí el guion pasa a ser blando y el salto no
 * cuenta, así «palabra» se encuentra aunque el PDF la parta.
 */
export function pageText(items: PdfTextItem[]): PageText {
  let raw = '';
  const segments: PageText['segments'] = [];
  items.forEach((item, index) => {
    segments.push({ item: index, start: raw.length, end: raw.length + item.str.length });
    raw += item.str;
    if (!item.hasEOL) return;
    let next: PdfTextItem | undefined;
    for (let i = index + 1; i < items.length && !next; i++) {
      if (items[i].str.trim() !== '') next = items[i];
    }
    if (LINE_END_HYPHEN.test(item.str) && next && /^\p{Ll}/u.test(next.str.trimStart())) {
      raw = raw.slice(0, -1) + SOFT_HYPHEN + ZERO_WIDTH_SPACE;
    } else {
      raw += ' ';
    }
  });
  return { raw, segments };
}

/** Los trozos que toca `from`–`to` del texto de la página, con la parte de cada uno. */
export function itemRanges(page: PageText, from: number, to: number): ItemRange[] {
  const ranges: ItemRange[] = [];
  for (const segment of page.segments) {
    if (segment.end <= from || segment.start >= to || segment.end === segment.start) continue;
    ranges.push({
      item: segment.item,
      from: Math.max(from, segment.start) - segment.start,
      to: Math.min(to, segment.end) - segment.start
    });
  }
  return ranges;
}

/** Las coincidencias de `needle` en los trozos de una página, cada una con sus trozos. */
export function matchRanges(items: PdfTextItem[], needle: string): ItemRange[][] {
  const text = pageText(items);
  return findAll(normalize(text.raw), needle).map((match) => itemRanges(text, match.from, match.to));
}

export interface PdfSearchOptions {
  limit: number;
  isCancelled(): boolean;
  onHits(hits: SearchHit[]): void;
  onProgress(done: number, total: number): void;
  /** Cede el hilo; por defecto, un turno del navegador cada unas milésimas de trabajo. */
  yieldToMain?: () => Promise<void>;
}

/** Cada cuánto se cede el hilo mientras se recorren las páginas. */
const WORK_SLICE_MS = 12;

const nextTurn = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

/**
 * Busca `needle` (la consulta ya normalizada) en todas las páginas, una por una y bajo demanda:
 * pide el texto de cada página, compara sin tildes ni mayúsculas y entrega los resultados a medida
 * que salen, con el avance («120 de 900 páginas»). Se detiene si se cancela o se llega al tope.
 */
export async function searchPages(
  pdf: SearchablePdf,
  needle: string,
  options: PdfSearchOptions
): Promise<SearchSummary> {
  const yieldToMain = options.yieldToMain ?? nextTurn;
  let found = 0;
  let anyText = false;
  let sliceStart = performance.now();

  for (let page = 1; page <= pdf.numPages; page++) {
    if (options.isCancelled()) break;
    let items: PdfTextItem[] = [];
    try {
      items = await pdf.textOf(page);
    } catch (error) {
      // Una página que no se puede leer no impide buscar en las demás
      console.warn('No se pudo leer el texto de una página', error);
    }
    if (options.isCancelled()) break;

    const text = pageText(items);
    if (text.raw.trim() !== '') anyText = true;
    // Se pide uno más del tope: así se sabe si había más sin recorrer el resto del libro
    const matches = findAll(normalize(text.raw), needle, options.limit + 1 - found);
    const hits: SearchHit[] = matches.map((match, index) => ({
      id: found + index + 1,
      label: `Página ${page}`,
      ...excerptAround(text.raw, match.from, match.to),
      target: { page, index }
    }));
    const shown = found + hits.length > options.limit ? hits.slice(0, options.limit - found) : hits;
    if (shown.length) {
      found += shown.length;
      options.onHits(shown);
    }
    options.onProgress(page, pdf.numPages);
    if (shown.length < hits.length) return { truncated: true, noText: false };

    if (performance.now() - sliceStart >= WORK_SLICE_MS) {
      await yieldToMain();
      sliceStart = performance.now();
    }
  }
  return { truncated: false, noText: !anyText && !options.isCancelled() };
}
