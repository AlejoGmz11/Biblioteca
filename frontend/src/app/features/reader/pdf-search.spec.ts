import { normalizeQuery } from '../../core/utils/search-text';
import { SearchHit } from './book-search';
import { PdfTextItem, SearchablePdf, itemRanges, matchRanges, pageText, searchPages } from './pdf-search';

const item = (str: string, hasEOL = false): PdfTextItem => ({ str, hasEOL });

describe('pageText', () => {
  it('puts the pieces one after the other and a space where the line ends', () => {
    const { raw } = pageText([item('Una canción', true), item('suave y larga', true), item('fin.')]);

    expect(raw).toBe('Una canción suave y larga fin.');
  });

  it('joins a word the PDF splits with a hyphen at the end of the line', () => {
    const { raw } = pageText([item('una pala-', true), item('bra larga')]);

    // El guion pasa a ser blando y el salto no cuenta: «palabra» se encuentra
    expect(raw).toBe('una pala­​bra larga');
  });

  it('keeps a hyphen that is not splitting a word', () => {
    expect(pageText([item('capítulo -', true), item('y sigue')]).raw).toBe('capítulo - y sigue');
    expect(pageText([item('Pala-', true), item('Bra')]).raw).toBe('Pala- Bra');
    expect(pageText([item('pala-')]).raw).toBe('pala-');
  });

  it('remembers where each piece is', () => {
    const { segments } = pageText([item('uno', true), item('dos')]);

    expect(segments).toEqual([
      { item: 0, start: 0, end: 3 },
      { item: 1, start: 4, end: 7 }
    ]);
  });
});

describe('itemRanges and matchRanges', () => {
  it('gives the part of each piece a match covers', () => {
    const items = [item('una can'), item('ción suave', true), item('otra canción')];

    expect(matchRanges(items, normalizeQuery('cancion'))).toEqual([
      [{ item: 0, from: 4, to: 7 }, { item: 1, from: 0, to: 4 }],
      [{ item: 2, from: 5, to: 12 }]
    ]);
  });

  it('marks both halves of a word split by a hyphen', () => {
    const items = [item('una pala-', true), item('bra larga')];

    expect(matchRanges(items, 'palabra')).toEqual([[{ item: 0, from: 4, to: 9 }, { item: 1, from: 0, to: 3 }]]);
  });

  it('skips the pieces that a match does not touch', () => {
    const page = pageText([item('antes'), item('palabra'), item('después')]);

    expect(itemRanges(page, 5, 12)).toEqual([{ item: 1, from: 0, to: 7 }]);
  });
});

describe('searchPages', () => {
  /** Un PDF de mentira con el texto de cada página; `null` es una página que no se puede leer. */
  function pdf(pages: (PdfTextItem[] | null)[]): SearchablePdf {
    return {
      numPages: pages.length,
      textOf: (n) => (pages[n - 1] ? Promise.resolve(pages[n - 1]!) : Promise.reject(new Error('ilegible')))
    };
  }

  const pages = [
    [item('Una canción suave.', true), item('Y otra cancion.')],
    [item('Nada que ver.')],
    [item('La CANCIÓN final,', true), item('la canción')]
  ];

  async function run(
    book: SearchablePdf,
    query: string,
    options: { limit?: number; isCancelled?: () => boolean; yieldToMain?: () => Promise<void> } = {}
  ) {
    const hits: SearchHit[] = [];
    const progress: number[][] = [];
    const summary = await searchPages(book, normalizeQuery(query), {
      limit: options.limit ?? 200,
      isCancelled: options.isCancelled ?? (() => false),
      onHits: (batch) => hits.push(...batch),
      onProgress: (done, total) => progress.push([done, total]),
      yieldToMain: options.yieldToMain ?? (() => Promise.resolve())
    });
    return { hits, progress, summary };
  }

  it('finds the text page by page, ignoring accents and case, with the page and its place on it', async () => {
    const { hits, summary } = await run(pdf(pages), 'cancion');

    expect(hits.map((hit) => [hit.label, hit.match, hit.target])).toEqual([
      ['Página 1', 'canción', { page: 1, index: 0 }],
      ['Página 1', 'cancion', { page: 1, index: 1 }],
      ['Página 3', 'CANCIÓN', { page: 3, index: 0 }],
      ['Página 3', 'canción', { page: 3, index: 1 }]
    ]);
    expect(hits.map((hit) => hit.id)).toEqual([1, 2, 3, 4]);
    expect(summary).toEqual({ truncated: false, noText: false });
  });

  it('keeps the ñ', async () => {
    const { hits } = await run(pdf([[item('un año largo y un ano')]]), 'año');

    expect(hits.map((hit) => hit.match)).toEqual(['año']);
  });

  it('finds a word split between two lines', async () => {
    const { hits } = await run(pdf([[item('una pala-', true), item('bra larga')]]), 'palabra');

    expect(hits).toHaveSize(1);
    expect(hits[0].match).toBe('palabra');
  });

  it('gives the passage around each hit', async () => {
    const { hits } = await run(pdf(pages), 'suave');

    expect(hits[0].before).toBe('Una canción ');
    expect(hits[0].after.startsWith('. Y otra cancion')).toBeTrue();
  });

  it('reports the progress page by page', async () => {
    const { progress } = await run(pdf(pages), 'cancion');

    expect(progress).toEqual([[1, 3], [2, 3], [3, 3]]);
  });

  it('stops at the cap and says there were more, without reading the rest of the book', async () => {
    const { hits, summary, progress } = await run(pdf(pages), 'cancion', { limit: 3 });

    expect(hits).toHaveSize(3);
    expect(summary).toEqual({ truncated: true, noText: false });
    expect(progress.at(-1)).toEqual([3, 3]);

    const exact = await run(pdf(pages), 'cancion', { limit: 4 });
    expect(exact.summary.truncated).toBeFalse();
  });

  it('can be cancelled between pages', async () => {
    let cancelled = false;
    const progress: number[] = [];
    const summary = await searchPages(pdf(pages), normalizeQuery('cancion'), {
      limit: 200,
      isCancelled: () => cancelled,
      onHits: () => undefined,
      onProgress: (done) => {
        progress.push(done);
        cancelled = true;
      }
    });

    expect(progress).toEqual([1]);
    expect(summary).toEqual({ truncated: false, noText: false });
  });

  it('flags a book without any text, such as a scanned PDF', async () => {
    const { hits, summary } = await run(pdf([[], [item('   ')], []]), 'cancion');

    expect(hits).toEqual([]);
    expect(summary.noText).toBeTrue();
    expect((await run(pdf(pages), 'zzzz')).summary.noText).toBeFalse();
  });

  it('skips a page that cannot be read and keeps going', async () => {
    spyOn(console, 'warn');

    const { hits, progress } = await run(pdf([null, pages[0]]), 'cancion');

    expect(hits).toHaveSize(2);
    expect(hits[0].target).toEqual({ page: 2, index: 0 });
    expect(progress).toEqual([[1, 2], [2, 2]]);
  });

  it('gives the thread back after a while of work', async () => {
    const yielded = jasmine.createSpy('yield').and.resolveTo();
    let now = 0;
    spyOn(performance, 'now').and.callFake(() => (now += 20));

    await run(pdf(pages), 'cancion', { yieldToMain: yielded });

    expect(yielded).toHaveBeenCalledTimes(3);
  });
});
