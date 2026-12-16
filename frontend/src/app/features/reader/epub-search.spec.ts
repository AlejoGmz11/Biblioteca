import ePub, { EpubCFI } from 'epubjs';
import type Book from 'epubjs/types/book';
import type Section from 'epubjs/types/section';
import { normalize, normalizeQuery } from '../../core/utils/search-text';
import { SearchHit } from './book-search';
import { SearchableSection, collectText, searchSections } from './epub-search';
import { buildEpub } from './testing/epub-fixture';

const CHAPTERS = [
  {
    title: 'Canciones',
    body:
      '<h1>Canción de cuna</h1>' +
      '<p>Una canción suave. La CANCION del año; no el ano.</p>' +
      '<p>La can<b>ci</b>ón se parte entre nodos.</p>'
  },
  {
    title: 'Texto',
    body:
      '<p>Una biblio&#173;teca grande y el an&#771;o pasado.</p>' +
      '<p>&#xFB01;n del camino</p>' +
      '<p>fin</p><p>inicio</p>' +
      '<p>silen<br/>cio total</p>'
  },
  { title: 'Vacío', body: '<p> </p><div><img alt="portada" src="x.png"/></div>' }
];
const LABELS = CHAPTERS.map((c) => c.title);

describe('searchSections (EPUB con epub.js de verdad)', () => {
  let book: Book;
  let sections: SearchableSection[];

  beforeAll(async () => {
    book = ePub(await buildEpub(CHAPTERS));
    await book.ready;
    sections = [];
    book.spine.each((section: Section) =>
      sections.push({
        index: section.index,
        load: () => book.load(section.url) as Promise<Document>,
        cfiFromRange: (range) => section.cfiFromRange(range)
      })
    );
  });

  afterAll(() => book.destroy());

  /** Todos los resultados de una búsqueda, con el resumen. */
  async function run(
    query: string,
    options: { limit?: number; isCancelled?: () => boolean; yieldToMain?: () => Promise<void> } = {}
  ) {
    const hits: SearchHit[] = [];
    const progress: [number, number][] = [];
    const summary = await searchSections(sections, normalizeQuery(query), {
      limit: options.limit ?? 200,
      isCancelled: options.isCancelled ?? (() => false),
      labelFor: (section) => LABELS[section.index],
      onHits: (batch) => hits.push(...batch),
      onProgress: (done, total) => progress.push([done, total]),
      yieldToMain: options.yieldToMain ?? (() => Promise.resolve())
    });
    return { hits, progress, summary };
  }

  /** El texto al que apunta un CFI, releyendo el documento. */
  async function textAt(hit: SearchHit): Promise<string> {
    const index = LABELS.indexOf(hit.label);
    const doc = (await sections[index].load())!;
    return new EpubCFI(hit.target as string).toRange(doc).toString();
  }

  it('finds "cancion" in "canción", in capitals and split across two nodes', async () => {
    const { hits } = await run('cancion');

    expect(hits.map((hit) => hit.match)).toEqual(['Canción', 'canción', 'CANCION', 'canción']);
    expect(hits.every((hit) => hit.label === 'Canciones')).toBeTrue();
    expect(hits.map((hit) => hit.id)).toEqual([1, 2, 3, 4]);
  });

  it('gives a CFI that leads to exactly the text found', async () => {
    const { hits } = await run('cancion');

    const texts = await Promise.all(hits.map(textAt));
    expect(texts.map((text) => normalize(text).text)).toEqual(['cancion', 'cancion', 'cancion', 'cancion']);
    expect(texts[3]).toBe('canción');
    // El CFI de una coincidencia que cruza <b> es un rango, no un punto
    expect(String(hits[3].target)).toContain(',');
  });

  it('keeps the ñ: "año" is not "ano"', async () => {
    const withTilde = await run('año');
    const without = await run('ano');

    // El «año» compuesto del primer capítulo y el descompuesto («an» + tilde) del segundo
    expect(withTilde.hits).toHaveSize(2);
    expect(await Promise.all(withTilde.hits.map(textAt))).toEqual(['año', 'año']);
    expect(without.hits.map((hit) => hit.match)).toEqual(['ano']);
  });

  it('sees through a soft hyphen, a ligature and a line break', async () => {
    expect((await run('biblioteca')).hits.map((h) => h.match)).toEqual(['biblioteca']);
    expect((await run('fin')).hits.map((h) => h.match)).toEqual(['ﬁn', 'fin']);
    expect((await run('silen cio')).hits.map((h) => h.match)).toEqual(['silen cio']);
  });

  it('never crosses from one paragraph to the next', async () => {
    expect((await run('fin inicio')).hits).toHaveSize(0);
    expect((await run('fininicio')).hits).toHaveSize(0);
  });

  it('gives the passage around each hit', async () => {
    const [first] = (await run('suave')).hits;

    expect(first.before).toBe('Una canción ');
    expect(first.match).toBe('suave');
    expect(first.after.startsWith('. La CANCION del año')).toBeTrue();
  });

  it('reports the progress section by section and says so when there is nothing', async () => {
    const { hits, progress, summary } = await run('palabraqueno');

    expect(hits).toHaveSize(0);
    expect(progress).toEqual([[1, 3], [2, 3], [3, 3]]);
    expect(summary).toEqual({ truncated: false, noText: false });
  });

  it('stops at the cap and says there were more', async () => {
    const { hits, summary, progress } = await run('cancion', { limit: 3 });

    expect(hits).toHaveSize(3);
    expect(summary).toEqual({ truncated: true, noText: false });
    // No sigue recorriendo el libro una vez que se supo que hay más
    expect(progress).toEqual([[1, 3]]);
  });

  it('does not say it was cut when the hits fit exactly', async () => {
    const { hits, summary } = await run('cancion', { limit: 4 });

    expect(hits).toHaveSize(4);
    expect(summary.truncated).toBeFalse();
  });

  it('can be cancelled between sections', async () => {
    let cancelled = false;
    const progress: number[] = [];

    const summary = await searchSections(sections, normalizeQuery('cancion'), {
      limit: 200,
      isCancelled: () => cancelled,
      labelFor: () => 'x',
      onHits: () => undefined,
      onProgress: (done) => {
        progress.push(done);
        cancelled = true;   // se cancela apenas se termina la primera sección
      },
      yieldToMain: () => Promise.resolve()
    });

    expect(progress).toEqual([1]);
    expect(summary).toEqual({ truncated: false, noText: false });
  });

  it('does not report a cancelled search as one without text', async () => {
    const summary = await searchSections(sections, normalizeQuery('cancion'), {
      limit: 200, isCancelled: () => true, labelFor: () => 'x', onHits: () => undefined, onProgress: () => undefined
    });

    expect(summary).toEqual({ truncated: false, noText: false });
  });

  it('gives the thread back between sections', async () => {
    const yielded = jasmine.createSpy('yield').and.resolveTo();

    await run('cancion', { yieldToMain: yielded });

    expect(yielded).toHaveBeenCalledTimes(3);
  });

  it('flags a book without any text', async () => {
    const empty = ePub(await buildEpub([{ title: 'Imagen', body: '<div><img alt="x" src="x.png"/></div>' }]));
    await empty.ready;
    const only: SearchableSection[] = [];
    empty.spine.each((section: Section) =>
      only.push({
        index: section.index,
        load: () => empty.load(section.url) as Promise<Document>,
        cfiFromRange: (range) => section.cfiFromRange(range)
      })
    );

    const summary = await searchSections(only, 'cancion', {
      limit: 10, isCancelled: () => false, labelFor: () => '', onHits: () => undefined, onProgress: () => undefined,
      yieldToMain: () => Promise.resolve()
    });
    empty.destroy();

    expect(summary.noText).toBeTrue();
  });

  it('skips a section that cannot be read and keeps going', async () => {
    const broken: SearchableSection = {
      index: 0, load: () => Promise.reject(new Error('no está en el archivo')), cfiFromRange: () => ''
    };
    spyOn(console, 'warn');

    const hits: SearchHit[] = [];
    const summary = await searchSections([broken, sections[0]], 'cancion', {
      limit: 10, isCancelled: () => false, labelFor: () => 'x', onHits: (batch) => hits.push(...batch),
      onProgress: () => undefined, yieldToMain: () => Promise.resolve()
    });

    expect(hits).toHaveSize(4);
    expect(summary.noText).toBeFalse();
  });

  it('skips a hit whose place cannot be turned into a CFI', async () => {
    spyOn(console, 'warn');
    const noCfi: SearchableSection = {
      ...sections[0],
      cfiFromRange: () => {
        throw new Error('sin CFI');
      }
    };

    const hits: SearchHit[] = [];
    await searchSections([noCfi], 'cancion', {
      limit: 10, isCancelled: () => false, labelFor: () => 'x', onHits: (batch) => hits.push(...batch),
      onProgress: () => undefined, yieldToMain: () => Promise.resolve()
    });

    expect(hits).toHaveSize(0);
  });

  it('does not touch the document that epub.js keeps for each section', async () => {
    const section = book.spine.get(0) as Section;
    await section.load(book.load.bind(book));
    const kept = section.document;

    await run('cancion');

    expect(section.document).toBe(kept);
    expect(section.contents).toBeDefined();
  });
});

describe('collectText', () => {
  const parse = (body: string) =>
    new DOMParser().parseFromString(
      `<html xmlns="http://www.w3.org/1999/xhtml"><head><title>No se busca acá</title><style>p{}</style></head><body>${body}</body></html>`,
      'application/xhtml+xml'
    );

  it('joins the text nodes, marks the paragraph breaks and ignores scripts and styles', () => {
    const { raw, segments } = collectText(parse('<p>uno <i>dos</i></p><p>tres</p><script>var x;</script><p>cuatro<br/>cinco</p>'));

    expect(raw).toBe('uno dos\u0001tres\u0001cuatro cinco');
    expect(segments.map((s) => s.node.data)).toEqual(['uno ', 'dos', 'tres', 'cuatro', 'cinco']);
    expect(segments.map((s) => s.start)).toEqual([0, 4, 8, 13, 20]);
  });
});
