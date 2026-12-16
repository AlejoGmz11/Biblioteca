import { BLOCK_BREAK, excerptAround, findAll, normalize } from '../../core/utils/search-text';
import { SearchHit, SearchSummary } from './book-search';

/**
 * Una sección del libro. `load` entrega su propio documento, sin pasar por el de epub.js: así
 * recorrer el libro no toca la sección que está en pantalla.
 */
export interface SearchableSection {
  index: number;
  load(): Promise<Document | null>;
  cfiFromRange(range: Range): string;
}

export interface EpubSearchOptions {
  /** Cuántos resultados como máximo. */
  limit: number;
  isCancelled(): boolean;
  /** El capítulo al que pertenece la sección. */
  labelFor(section: SearchableSection): string;
  onHits(hits: SearchHit[]): void;
  onProgress(done: number, total: number): void;
  /** Cede el hilo entre secciones; por defecto, un turno del navegador. */
  yieldToMain?: () => Promise<void>;
}

const BLOCKS = new Set([
  'address', 'article', 'aside', 'blockquote', 'body', 'caption', 'center', 'dd', 'details', 'dialog', 'div', 'dl',
  'dt', 'fieldset', 'figcaption', 'figure', 'footer', 'form', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'header',
  'hgroup', 'hr', 'li', 'main', 'nav', 'ol', 'p', 'pre', 'section', 'table', 'tbody', 'td', 'tfoot', 'th', 'thead',
  'tr', 'ul'
]);
const NOT_TEXT = new Set(['script', 'style', 'title', 'head', 'noscript', 'template']);

interface Segment {
  node: Text;
  /** Dónde empieza este nodo en el texto de la sección. */
  start: number;
}

export interface CollectedText {
  raw: string;
  segments: Segment[];
}

function blockOf(node: Node): Element | null {
  for (let parent = node.parentElement; parent; parent = parent.parentElement) {
    if (BLOCKS.has(parent.localName.toLowerCase())) return parent;
  }
  return null;
}

/**
 * El texto de la sección: los nodos de texto uno tras otro, con una marca entre bloques (así una
 * coincidencia no pasa de un párrafo a otro) y un espacio en cada salto de línea. Se recuerda en
 * qué nodo cae cada letra.
 */
export function collectText(doc: Document): CollectedText {
  const root = doc.body ?? doc.getElementsByTagName('body')[0] ?? doc.documentElement;
  const segments: Segment[] = [];
  let raw = '';
  let previousBlock: Element | null = null;

  const walker = doc.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
    acceptNode(node: Node): number {
      if (node.nodeType === Node.TEXT_NODE) return NodeFilter.FILTER_ACCEPT;
      const name = (node as Element).localName.toLowerCase();
      if (NOT_TEXT.has(name)) return NodeFilter.FILTER_REJECT;
      return name === 'br' ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP;
    }
  });
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node.nodeType !== Node.TEXT_NODE) {
      raw += ' ';
      continue;
    }
    const text = node as Text;
    const block = blockOf(text);
    if (previousBlock && block !== previousBlock && raw.length > 0) raw += BLOCK_BREAK;
    previousBlock = block;
    segments.push({ node: text, start: raw.length });
    raw += text.data;
  }
  return { raw, segments };
}

/** El nodo en el que cae la posición `at` del texto de la sección. */
function segmentAt(segments: Segment[], at: number): Segment {
  let low = 0;
  let high = segments.length - 1;
  while (low < high) {
    const middle = (low + high + 1) >> 1;
    if (segments[middle].start <= at) low = middle;
    else high = middle - 1;
  }
  return segments[low];
}

/** El rango del documento que corresponde a `from`–`to` del texto de la sección. */
export function rangeFor(doc: Document, collected: CollectedText, from: number, to: number): Range {
  const first = segmentAt(collected.segments, from);
  const last = segmentAt(collected.segments, to - 1);
  const range = doc.createRange();
  range.setStart(first.node, from - first.start);
  range.setEnd(last.node, to - last.start);
  return range;
}

const nextTurn = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

/**
 * Busca `needle` (la consulta ya normalizada) en cada sección del libro, una por una: carga la
 * sección, une sus nodos de texto, compara sin tildes ni mayúsculas y genera el CFI de cada
 * coincidencia. Entrega los resultados a medida que salen, cede el hilo entre secciones y se
 * detiene si se cancela o se llega al tope.
 */
export async function searchSections(
  sections: SearchableSection[],
  needle: string,
  options: EpubSearchOptions
): Promise<SearchSummary> {
  const yieldToMain = options.yieldToMain ?? nextTurn;
  let found = 0;
  let anyText = false;

  for (let done = 0; done < sections.length; done++) {
    if (options.isCancelled()) break;
    const section = sections[done];
    let truncated = false;
    try {
      const doc = await section.load();
      // Se pudo haber cancelado mientras se descargaba la sección
      if (options.isCancelled()) break;
      if (doc && !doc.getElementsByTagName('parsererror').length) {
        const collected = collectText(doc);
        if (collected.raw.trim() !== '') anyText = true;
        // Se pide uno más del tope: así se sabe si había más sin recorrer el resto del libro
        const hits = hitsIn(doc, section, collected, needle, options.limit + 1 - found, found, options.labelFor(section));
        const shown = found + hits.length > options.limit ? hits.slice(0, options.limit - found) : hits;
        truncated = shown.length < hits.length;
        if (shown.length) {
          found += shown.length;
          options.onHits(shown);
        }
      }
    } catch (error) {
      // Una sección que no se puede leer no impide buscar en las demás
      console.warn('No se pudo buscar en una sección del libro', error);
    }
    options.onProgress(done + 1, sections.length);
    if (truncated) return { truncated: true, noText: false };
    await yieldToMain();
  }
  return { truncated: false, noText: !anyText && !options.isCancelled() };
}

function hitsIn(
  doc: Document,
  section: SearchableSection,
  collected: CollectedText,
  needle: string,
  room: number,
  alreadyFound: number,
  label: string
): SearchHit[] {
  if (room <= 0 || collected.segments.length === 0) return [];
  const matches = findAll(normalize(collected.raw), needle, room);
  const hits: SearchHit[] = [];
  for (const match of matches) {
    try {
      const cfi = section.cfiFromRange(rangeFor(doc, collected, match.from, match.to));
      hits.push({ id: alreadyFound + hits.length + 1, label, ...excerptAround(collected.raw, match.from, match.to), target: cfi });
    } catch (error) {
      console.warn('No se pudo ubicar una coincidencia', error);
    }
  }
  return hits;
}
