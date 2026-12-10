import { NextRead, Saga, SagaBook } from '../models';

/** Bilogía, trilogía o saga: según el total si se indicó y, si no, según los libros que hay. */
export function sagaKind(saga: Pick<Saga, 'totalBooks' | 'ownedCount'>): string {
  switch (saga.totalBooks ?? saga.ownedCount) {
    case 2:
      return 'Bilogía';
    case 3:
      return 'Trilogía';
    default:
      return 'Saga';
  }
}

export interface SagaProgress {
  done: number;
  total: number;
  /** Sin total indicado, se mide sobre los libros que se tienen. */
  estimated: boolean;
  percent: number;
}

/** Cuántos libros se leyeron: sobre el total indicado o, sin él, sobre los que se tienen. */
export function sagaProgress(saga: Pick<Saga, 'totalBooks' | 'ownedCount' | 'finishedCount'>): SagaProgress {
  const total = Math.max(saga.totalBooks ?? 0, saga.ownedCount);
  const done = Math.min(saga.finishedCount, total);
  return {
    done,
    total,
    estimated: !saga.totalBooks,
    percent: total ? Math.round((done / total) * 100) : 0
  };
}

export function sagaProgressText(progress: SagaProgress): string {
  return `${progress.done} de ${progress.total} leídos${progress.estimated ? ' (de los que tenés)' : ''}`;
}

/** Lo que sigue en la saga, en una frase; vacío si no hay nada que decir. */
export function nextReadText(next: NextRead | null | undefined, finishedCount: number): string {
  switch (next?.kind) {
    case 'CONTINUE':
      return `Seguís con «${next.title}»`;
    case 'NEXT':
      return `Sigue «${next.title}»`;
    case 'MISSING':
      return `Te falta el n.º ${next.missingOrder}`;
    default:
      return finishedCount > 0 ? 'Saga completa' : '';
  }
}

/** Una saga empezada a la que todavía le queda algo: lo que se muestra en el panel. */
export function isInProgress(saga: Saga): boolean {
  return !!saga.nextBook && (saga.finishedCount > 0 || saga.readingCount > 0);
}

/** Cómo está un libro de la saga, en una palabra. */
export function bookState(book: Pick<SagaBook, 'status' | 'timesRead'>): string {
  if (book.status === 'READING') {
    return book.timesRead > 0 ? 'Releyendo' : 'Leyendo';
  }
  if (book.timesRead > 0) {
    return book.timesRead > 1 ? `Leído ${book.timesRead} veces` : 'Leído';
  }
  return 'Pendiente';
}
