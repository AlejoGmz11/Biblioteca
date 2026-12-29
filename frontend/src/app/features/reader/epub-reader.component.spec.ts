import { ComponentFixture, TestBed } from '@angular/core/testing';
import JSZip from 'jszip';
import { SearchHit, SearchSummary } from './book-search';
import { buildEpub } from './testing/epub-fixture';
import {
  EpubReaderComponent,
  ReadingProgress,
  dropStaleLocations,
  extractWord,
  locationsCacheKey
} from './epub-reader.component';

/** EPUB mínimo con texto para varias pantallas (jszip viene con epub.js). */
function sampleEpub(): Promise<ArrayBuffer> {
  const xhtml = (body: string) =>
    '<?xml version="1.0" encoding="UTF-8"?><html xmlns="http://www.w3.org/1999/xhtml" ' +
    `xmlns:epub="http://www.idpf.org/2007/ops"><head><title>Prueba</title></head><body>${body}</body></html>`;
  const paragraphs = Array.from(
    { length: 80 },
    (_, i) => `<p>Párrafo ${i + 1}. La biblioteca guardaba silencio mientras la tarde avanzaba entre los estantes.</p>`
  ).join('');

  const zip = new JSZip();
  zip.file('mimetype', 'application/epub+zip', { compression: 'STORE' });
  zip.file(
    'META-INF/container.xml',
    '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">' +
      '<rootfiles><rootfile full-path="content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>'
  );
  zip.file(
    'content.opf',
    '<?xml version="1.0" encoding="UTF-8"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id">' +
      '<metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">urn:uuid:prueba</dc:identifier>' +
      '<dc:title>Prueba</dc:title><dc:language>es</dc:language></metadata><manifest>' +
      '<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>' +
      '<item id="c1" href="c1.xhtml" media-type="application/xhtml+xml"/></manifest>' +
      '<spine><itemref idref="c1"/></spine></package>'
  );
  zip.file('nav.xhtml', xhtml('<nav epub:type="toc"><ol><li><a href="c1.xhtml">Capítulo 1</a></li></ol></nav>'));
  zip.file('c1.xhtml', xhtml(paragraphs));
  return zip.generateAsync({ type: 'arraybuffer' });
}

/** Qué se informa como avance de lectura, con epub.js maquetando de verdad. */
describe('EpubReaderComponent — posiciones que informa', () => {
  let fixture: ComponentFixture<EpubReaderComponent>;
  let reported: string[];

  /** Tiempo para que epub.js recoloque la página y avise. */
  const settle = () => new Promise((resolve) => setTimeout(resolve, 700));

  async function turnPage(): Promise<void> {
    fixture.componentInstance.next();
    await settle();
  }

  async function resizeViewer(width: number): Promise<void> {
    (fixture.nativeElement as HTMLElement).style.width = `${width}px`;
    await settle();
  }

  async function changeFontSize(size: number): Promise<void> {
    fixture.componentRef.setInput('fontSize', size);
    await settle();
  }

  beforeEach(async () => {
    fixture = TestBed.createComponent(EpubReaderComponent);
    const host = fixture.nativeElement as HTMLElement;
    host.style.width = '600px';
    host.style.height = '600px';
    reported = [];
    fixture.componentInstance.locationChange.subscribe((cfi) => reported.push(cfi));
    const loaded = new Promise<void>((resolve) => fixture.componentInstance.loaded.subscribe(() => resolve()));
    fixture.componentRef.setInput('data', await sampleEpub());
    fixture.autoDetectChanges();
    await loaded;
    await settle();
  });

  it('reports nothing when the book is opened or laid out again before reading', async () => {
    await resizeViewer(420);
    await changeFontSize(140);

    expect(reported).toEqual([]);
  });

  it('reports the places the reader moves to', async () => {
    await turnPage();

    expect(reported.length).toBeGreaterThan(0);
  });

  it('reports nothing new when the viewer changes size after reading', async () => {
    await turnPage();
    const moves = reported.length;

    await resizeViewer(420);

    expect(reported.slice(moves)).toEqual([]);
  });

  it('reports nothing new when the font size changes after reading', async () => {
    await turnPage();
    const moves = reported.length;

    await changeFontSize(140);

    expect(reported.slice(moves)).toEqual([]);
  });

  it('tells which part of the book is on screen once it knows how long it is', async () => {
    let last: ReadingProgress | undefined;
    fixture.componentInstance.progressChange.subscribe((progress) => (last = progress));

    await turnPage();

    expect(last!.span!.to).toBeGreaterThan(last!.span!.from);
    expect(last!.span!.to).toBeLessThanOrEqual(1);
    expect(last!.atEnd).toBeFalse();
    expect(last!.estimatedPages).toBeGreaterThan(0);
  });

  it('keeps the same number of pages whatever the font or window size', async () => {
    const totals: number[] = [];
    fixture.componentInstance.progressChange.subscribe((progress) => totals.push(progress.totalPages!));

    await turnPage();
    await resizeViewer(420);
    await changeFontSize(140);
    await turnPage();

    expect(totals.length).toBeGreaterThan(1);
    expect(new Set(totals).size).toBe(1);
  });

  it('counts with the pages of the book record when it has them', async () => {
    let last: ReadingProgress | undefined;
    fixture.componentInstance.progressChange.subscribe((progress) => (last = progress));
    fixture.componentRef.setInput('bookPages', 480);

    await turnPage();

    expect(last!.totalPages).toBe(480);
    expect(last!.page).toBeGreaterThan(1);
    expect(last!.page).toBeLessThanOrEqual(480);
  });

  it('reports again when the reader moves after a new layout', async () => {
    await turnPage();
    await resizeViewer(420);
    await changeFontSize(140);
    const moves = reported.length;

    await turnPage();

    expect(reported.length).toBeGreaterThan(moves);
  });
});

describe('caché de localizaciones', () => {
  afterEach(() => localStorage.clear());

  it('changes the key when the file of a book is replaced', () => {
    expect(locationsCacheKey('1', 100)).not.toBe(locationsCacheKey('1', 200));
  });

  it('drops older versions of that book only', () => {
    const current = locationsCacheKey('1', 200);
    localStorage.setItem('mylibrary-epub-locations-1', 'sin versión');
    localStorage.setItem(locationsCacheKey('1', 100), 'anterior');
    localStorage.setItem(current, 'actual');
    localStorage.setItem(locationsCacheKey('12', 100), 'otro libro');

    dropStaleLocations(localStorage, '1', current);

    expect(localStorage.getItem('mylibrary-epub-locations-1')).toBeNull();
    expect(localStorage.getItem(locationsCacheKey('1', 100))).toBeNull();
    expect(localStorage.getItem(current)).toBe('actual');
    expect(localStorage.getItem(locationsCacheKey('12', 100))).toBe('otro libro');
  });
});

describe('extractWord', () => {
  it('trims the trailing space a double click selects on Windows', () => {
    expect(extractWord('faroles ')).toBe('faroles');
  });

  it('removes punctuation around the word', () => {
    expect(extractWord('«Hogwarts,»')).toBe('Hogwarts');
    expect(extractWord('—Hay')).toBe('Hay');
  });

  it('keeps accents, apostrophes and hyphens inside the word', () => {
    expect(extractWord('habían')).toBe('habían');
    expect(extractWord("d'Artagnan")).toBe("d'Artagnan");
    expect(extractWord('hispano-americano')).toBe('hispano-americano');
  });

  it('ignores anything that is not a single word', () => {
    expect(extractWord('')).toBeNull();
    expect(extractWord('   ')).toBeNull();
    expect(extractWord('dos palabras')).toBeNull();
    expect(extractWord('1234')).toBeNull();
    expect(extractWord('a'.repeat(61))).toBeNull();
  });
});

/** Buscar dentro del libro con el visor de verdad (epub.js maquetando). */
describe('EpubReaderComponent — buscar dentro del libro', () => {
  const longText = (tag: string) =>
    Array.from({ length: 40 }, (_, i) => `<p>Texto ${tag} ${i + 1}. La biblioteca guardaba silencio entre los estantes.</p>`).join('');
  const CHAPTERS = [
    { title: 'Capítulo uno', body: `${longText('uno')}<p>Una canción suave al final del uno.</p>` },
    { title: 'Capítulo dos', body: '<p>Nada que ver aquí.</p>' },
    { title: 'Capítulo tres', body: `${longText('tres')}<p>La CANCION final del tres.</p>` }
  ];

  let fixture: ComponentFixture<EpubReaderComponent>;
  let component: EpubReaderComponent;
  let reported: string[];
  let chapters: (string | null)[];
  const settle = (ms = 800) => new Promise((resolve) => setTimeout(resolve, ms));

  /** Hace una búsqueda y espera a que termine. */
  function find(query: string) {
    return new Promise<{ hits: SearchHit[]; summary: SearchSummary; progress: number[][] }>((resolve) => {
      const hits: SearchHit[] = [];
      const progress: number[][] = [];
      component.search(query, {
        onHits: (batch) => hits.push(...batch),
        onProgress: (done, total) => progress.push([done, total]),
        onDone: (summary) => resolve({ hits, summary, progress })
      });
    });
  }

  beforeEach(async () => {
    fixture = TestBed.createComponent(EpubReaderComponent);
    const host = fixture.nativeElement as HTMLElement;
    host.style.width = '600px';
    host.style.height = '600px';
    component = fixture.componentInstance;
    reported = [];
    chapters = [];
    component.locationChange.subscribe((cfi) => reported.push(cfi));
    component.chapterChange.subscribe((label) => chapters.push(label));
    const loaded = new Promise<void>((resolve) => component.loaded.subscribe(() => resolve()));
    fixture.componentRef.setInput('data', await buildEpub(CHAPTERS));
    fixture.autoDetectChanges();
    await loaded;
    await settle();
  });

  it('finds the text in every chapter, in order, with the chapter each hit belongs to', async () => {
    const { hits, summary, progress } = await find('cancion');

    expect(hits.map((hit) => hit.label)).toEqual(['Capítulo uno', 'Capítulo tres']);
    expect(hits.map((hit) => hit.match)).toEqual(['canción', 'CANCION']);
    expect(summary).toEqual({ truncated: false, noText: false });
    expect(progress.at(-1)).toEqual([3, 3]);
  });

  it('says there is nothing to search for when the query is too short', async () => {
    const { hits, summary } = await find('a');

    expect(hits).toEqual([]);
    expect(summary).toEqual({ truncated: false, noText: false });
  });

  it('stops when it is cancelled', async () => {
    let done = false;
    const hits: SearchHit[] = [];
    const run = component.search('cancion', {
      onHits: (batch) => hits.push(...batch),
      onProgress: () => undefined,
      onDone: () => (done = true)
    });

    run.cancel();
    await settle(300);

    expect(done).toBeFalse();
    expect(hits).toHaveSize(0);
  });

  it('goes to a result in another chapter without reporting it as moving', async () => {
    const { hits } = await find('cancion');
    expect(chapters.at(-1)).toBe('Capítulo uno');

    expect(await component.open(hits[1])).toBeTrue();
    await settle();

    expect(chapters.at(-1)).toBe('Capítulo tres');
    expect(reported).toEqual([]);
  });

  it('marks the result for a moment and unmarks it', async () => {
    const { hits } = await find('cancion');

    await component.open(hits[1]);

    expect((component as any).markedCfi).toBe(hits[1].target);
    (component as any).clearMark();
    expect((component as any).markedCfi).toBeNull();
  });

  it('reports the next page turn as moving after having gone to a result', async () => {
    const { hits } = await find('cancion');
    await component.open(hits[1]);
    await settle();
    expect(reported).toEqual([]);

    component.next();
    await settle();

    expect(reported.length).toBeGreaterThan(0);
  });

  it('goes back to where it was without reporting it', async () => {
    const before = component.point();
    expect(before).not.toBeNull();
    const { hits } = await find('cancion');
    await component.open(hits[1]);
    await settle();

    await component.returnTo(before!);
    await settle();

    expect(chapters.at(-1)).toBe('Capítulo uno');
    expect(reported).toEqual([]);
  });

  it('does not open anything that is not a CFI', async () => {
    expect(await component.open({ id: 1, label: 'x', before: '', match: '', after: '', target: { page: 2, index: 0 } })).toBeFalse();
  });

  it('asks the reader to search with Ctrl+F inside the book, and to close with Escape', () => {
    const rendition = (component as any).rendition;
    let searches = 0;
    let escapes = 0;
    component.searchRequested.subscribe(() => searches++);
    component.escapePressed.subscribe(() => escapes++);
    const preventDefault = jasmine.createSpy('preventDefault');

    rendition.emit('keydown', { key: 'f', ctrlKey: true, preventDefault });
    rendition.emit('keydown', { key: 'Escape', preventDefault });

    expect(searches).toBe(1);
    expect(escapes).toBe(1);
    expect(preventDefault).toHaveBeenCalledTimes(1);
  });
});

/** Una ilustración grande se achica solo cuando comparte la página con texto. */
describe('EpubReaderComponent — imágenes', () => {
  async function bodyClassOf(body: string): Promise<boolean> {
    const fixture = TestBed.createComponent(EpubReaderComponent);
    const host = fixture.nativeElement as HTMLElement;
    host.style.width = '600px';
    host.style.height = '600px';
    const loaded = new Promise<void>((resolve) => fixture.componentInstance.loaded.subscribe(() => resolve()));
    fixture.componentRef.setInput('data', await buildEpub([{ title: 'Uno', body }]));
    fixture.autoDetectChanges();
    await loaded;
    await new Promise((resolve) => setTimeout(resolve, 700));
    return host.querySelector('iframe')!.contentDocument!.body.classList.contains('reader-text-page');
  }

  it('marks a chapter with text', async () => {
    expect(await bodyClassOf(`<p>${'La biblioteca guardaba silencio. '.repeat(20)}</p>`)).toBeTrue();
  });

  it('leaves a cover or plate page alone', async () => {
    expect(await bodyClassOf('<h1>Portada</h1>')).toBeFalse();
  });
});

/** El iframe del libro no hereda la escala de la app: el lector se la pasa. */
describe('EpubReaderComponent — escala de la app', () => {
  afterEach(() => document.documentElement.style.removeProperty('--ui-scale'));

  it('shrinks the book font by the same scale as the app', async () => {
    document.documentElement.style.setProperty('--ui-scale', '0.75');
    const fixture = TestBed.createComponent(EpubReaderComponent);
    const host = fixture.nativeElement as HTMLElement;
    host.style.width = '600px';
    host.style.height = '600px';
    const loaded = new Promise<void>((resolve) => fixture.componentInstance.loaded.subscribe(() => resolve()));
    fixture.componentRef.setInput('data', await buildEpub([{ title: 'Uno', body: '<p>Hola.</p>' }]));
    fixture.autoDetectChanges();
    await loaded;
    await new Promise((resolve) => setTimeout(resolve, 700));
    const frame = host.querySelector('iframe')!;
    expect(frame.contentWindow!.getComputedStyle(frame.contentDocument!.body).fontSize).toBe('12px');
  });
});
