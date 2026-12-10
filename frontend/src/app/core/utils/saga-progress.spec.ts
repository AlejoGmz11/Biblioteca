import { Saga } from '../models';
import { bookState, isInProgress, nextReadText, sagaKind, sagaProgress, sagaProgressText } from './saga-progress';

function saga(over: Partial<Saga> = {}): Saga {
  return { id: 1, name: 'Dune', bookCount: 3, ownedCount: 3, finishedCount: 0, readingCount: 0, covers: [], ...over };
}

describe('sagaKind', () => {
  it('names the saga after the total when it is known', () => {
    expect(sagaKind({ totalBooks: 3, ownedCount: 2 })).toBe('Trilogía');
    expect(sagaKind({ totalBooks: 2, ownedCount: 1 })).toBe('Bilogía');
  });

  it('falls back to the books you have', () => {
    expect(sagaKind({ totalBooks: null, ownedCount: 3 })).toBe('Trilogía');
    expect(sagaKind({ ownedCount: 2 })).toBe('Bilogía');
  });

  it('is just a saga from four books, or with a single one', () => {
    expect(sagaKind({ totalBooks: 7, ownedCount: 2 })).toBe('Saga');
    expect(sagaKind({ ownedCount: 1 })).toBe('Saga');
  });
});

describe('sagaProgress', () => {
  it('measures over the total when it is known', () => {
    const progress = sagaProgress(saga({ totalBooks: 4, ownedCount: 2, finishedCount: 1 }));

    expect(progress).toEqual({ done: 1, total: 4, estimated: false, percent: 25 });
  });

  it('measures over the books you have, and says so, without a total', () => {
    const progress = sagaProgress(saga({ totalBooks: null, ownedCount: 3, finishedCount: 2 }));

    expect(progress).toEqual({ done: 2, total: 3, estimated: true, percent: 67 });
    expect(sagaProgressText(progress)).toBe('2 de 3 leídos (de los que tenés)');
    expect(sagaProgressText(sagaProgress(saga({ totalBooks: 3, finishedCount: 1 })))).toBe('1 de 3 leídos');
  });

  it('never has a total below the books you own', () => {
    expect(sagaProgress(saga({ totalBooks: 2, ownedCount: 3, finishedCount: 3 })).total).toBe(3);
  });

  it('is empty for a saga without books', () => {
    expect(sagaProgress(saga({ ownedCount: 0, finishedCount: 0 })).percent).toBe(0);
  });
});

describe('nextReadText', () => {
  it('says what comes next', () => {
    expect(nextReadText({ kind: 'CONTINUE', bookId: 1, title: 'Dune' }, 0)).toBe('Seguís con «Dune»');
    expect(nextReadText({ kind: 'NEXT', bookId: 2, title: 'Mesías' }, 1)).toBe('Sigue «Mesías»');
    expect(nextReadText({ kind: 'MISSING', missingOrder: 2 }, 1)).toBe('Te falta el n.º 2');
  });

  it('says the saga is complete only after reading something', () => {
    expect(nextReadText(null, 3)).toBe('Saga completa');
    expect(nextReadText(undefined, 0)).toBe('');
  });
});

describe('isInProgress', () => {
  const next = { kind: 'NEXT' as const, bookId: 2, title: 'Mesías' };

  it('needs something started and something left', () => {
    expect(isInProgress(saga({ finishedCount: 1, nextBook: next }))).toBeTrue();
    expect(isInProgress(saga({ readingCount: 1, nextBook: next }))).toBeTrue();
    expect(isInProgress(saga({ nextBook: next }))).toBeFalse();
    expect(isInProgress(saga({ finishedCount: 3, nextBook: null }))).toBeFalse();
  });
});

describe('bookState', () => {
  it('describes each book in a word', () => {
    expect(bookState({ status: 'PENDING', timesRead: 0 })).toBe('Pendiente');
    expect(bookState({ status: 'READING', timesRead: 0 })).toBe('Leyendo');
    expect(bookState({ status: 'FINISHED', timesRead: 1 })).toBe('Leído');
  });

  it('shows rereads', () => {
    expect(bookState({ status: 'READING', timesRead: 1 })).toBe('Releyendo');
    expect(bookState({ status: 'FINISHED', timesRead: 2 })).toBe('Leído 2 veces');
    expect(bookState({ status: 'PENDING', timesRead: 1 })).toBe('Leído');
  });
});
