/** Tope de resultados de una búsqueda dentro del libro: pasado eso ya no sirve mirarlos uno por uno. */
export const MAX_HITS = 200;

/** Un resultado de la búsqueda dentro del libro. */
export interface SearchHit {
  /** Número de orden: 1, 2, 3… */
  id: number;
  /** Dónde está: el capítulo en un EPUB, la página en un PDF. */
  label: string;
  /** El pasaje: lo anterior, lo encontrado y lo que sigue. */
  before: string;
  match: string;
  after: string;
  /**
   * Lo que el lector necesita para llevarte ahí: el CFI en un EPUB; en un PDF, la página y cuál de
   * las coincidencias de esa página es.
   */
  target: string | { page: number; index: number };
}

export interface SearchSummary {
  /** Había más de {@link MAX_HITS} y se cortó. */
  truncated: boolean;
  /** El libro no tiene texto que buscar (p. ej. un PDF escaneado). */
  noText: boolean;
  /** No se pudo recorrer el libro. */
  failed?: boolean;
}

export interface SearchHandlers {
  /** Lo que se va encontrando, en orden de lectura. */
  onHits(hits: SearchHit[]): void;
  /** Cuánto se lleva recorrido: secciones en un EPUB, páginas en un PDF. */
  onProgress(done: number, total: number): void;
  onDone(summary: SearchSummary): void;
}

export interface SearchRun {
  cancel(): void;
}

/** Un lugar del libro al que se puede volver. */
export type ReaderPoint = { cfi: string } | { page: number };

/** Lo que el lector ofrece a la búsqueda, sea EPUB o PDF. */
export interface BookSearcher {
  /** Recorre el libro con una consulta ya normalizada. Se puede cancelar. */
  search(query: string, handlers: SearchHandlers): SearchRun;
  /** Lleva al resultado y lo marca un momento, sin contar como avanzar. */
  open(hit: SearchHit): Promise<boolean>;
  /** Dónde se está ahora, para poder volver; null si todavía no se sabe. */
  point(): ReaderPoint | null;
  /** Vuelve a un lugar sin contar como avanzar. */
  returnTo(point: ReaderPoint): Promise<void>;
}
