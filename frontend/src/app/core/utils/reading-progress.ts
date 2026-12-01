import { Book } from '../models';

type Readable = Pick<Book, 'pages' | 'session'>;

/** Diferencia entre página y avance a partir de la cual la página quedó vieja. */
const PAGE_TOLERANCE = 0.005;

/** Avance de la lectura actual de 0 a 1: el guardado o, si no hay, la página sobre el total. */
export function readingFraction({ session, pages }: Readable): number | null {
  if (session?.progress != null) return session.progress;
  return session?.currentPage && pages ? Math.min(1, session.currentPage / pages) : null;
}

/** Avance de la lectura actual de 0 a 100, o null si no se sabe. */
export function readingPercent(book: Readable): number | null {
  const fraction = readingFraction(book);
  return fraction === null ? null : Math.min(100, Math.round(fraction * 100));
}

/**
 * La página guardada si todavía describe el avance: el lector puede haber seguido
 * (en un EPUB, o en un PDF con otra cantidad de páginas) sin que corresponda.
 */
export function currentPageOf({ session, pages }: Readable): number | null {
  const page = session?.currentPage;
  if (page == null || !pages) return null;
  const progress = session?.progress;
  return progress == null || Math.abs(page / pages - progress) < PAGE_TOLERANCE ? page : null;
}
