import { ComponentFixture, TestBed } from '@angular/core/testing';
import { SearchHit } from './book-search';
import { PdfReaderComponent } from './pdf-reader.component';
import { buildPdf } from './testing/pdf-fixture';

/** El lector de PDF con pdf.js de verdad: dibuja, tiene capa de texto, se puede seleccionar y buscar. */
describe('PdfReaderComponent (con pdf.js)', () => {
  let fixture: ComponentFixture<PdfReaderComponent>;
  let component: PdfReaderComponent;
  let words: string[];
  let totals: number[];
  let hasText: boolean[];

  const host = () => fixture.nativeElement as HTMLElement;
  const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

  async function waitFor(what: string, probe: () => boolean, timeout = 8000): Promise<void> {
    const end = Date.now() + timeout;
    while (Date.now() < end) {
      if (probe()) return;
      await sleep(40);
    }
    throw new Error(`Tiempo agotado: ${what}`);
  }

  /** La página ya tiene su lienzo y su capa de texto. */
  const textReady = (box: Element | null) =>
    !!box && (box.querySelector('canvas')?.width ?? 0) > 0 && !!box.querySelector('.textLayer span') && !!box.querySelector('.endOfContent');
  const boxOf = (page?: number) =>
    host().querySelector(page === undefined ? '.pdf-page' : `.pdf-page[data-page="${page}"]`);

  async function open(pages: string[][], options: { mode?: 'page' | 'scroll'; height?: number } = {}): Promise<void> {
    fixture = TestBed.createComponent(PdfReaderComponent);
    component = fixture.componentInstance;
    host().style.display = 'block';
    host().style.width = '600px';
    host().style.height = `${options.height ?? 800}px`;
    words = [];
    totals = [];
    hasText = [];
    component.wordSelected.subscribe((word) => words.push(word));
    component.totalPages.subscribe((total) => totals.push(total));
    component.textAvailable.subscribe((value) => hasText.push(value));
    fixture.componentRef.setInput('data', buildPdf(pages));
    if (options.mode) fixture.componentRef.setInput('mode', options.mode);
    const loaded = new Promise<void>((resolve) => component.loaded.subscribe(() => resolve()));
    fixture.autoDetectChanges();
    await loaded;
  }

  /** Selecciona `text` dentro de la capa de texto y avisa del cambio, como hace el navegador. */
  function select(text: string): void {
    const span = Array.from(host().querySelectorAll<HTMLElement>('.textLayer span')).find((s) => s.textContent?.includes(text))!;
    const node = span.firstChild!;
    const start = node.textContent!.indexOf(text);
    const range = document.createRange();
    range.setStart(node, start);
    range.setEnd(node, start + text.length);
    window.getSelection()!.removeAllRanges();
    window.getSelection()!.addRange(range);
    document.dispatchEvent(new Event('selectionchange'));
  }

  afterEach(() => window.getSelection()?.removeAllRanges());

  describe('en modo página', () => {
    const PAGES = [
      ['Una canción suave y larga.', 'Segundo renglón de la página.'],
      ['Nada que ver en la segunda.'],
      ['La CANCIÓN final de la tercera.', 'una pala-', 'bra partida.']
    ];

    beforeEach(async () => {
      await open(PAGES);
      await waitFor('la primera página', () => textReady(boxOf()));
    });

    it('draws the page and its invisible text layer on top', () => {
      expect(totals).toEqual([3]);
      const box = boxOf()!;
      const canvas = box.querySelector('canvas')!;
      expect(canvas.width).toBeGreaterThan(0);
      expect(box.querySelector('.textLayer')!.textContent).toContain('Una canción suave y larga.');
      // El recuadro tiene el tamaño de la página dibujada y la capa de texto lo llena
      expect(box.clientWidth).toBe(canvas.clientWidth);
      expect(getComputedStyle(box.querySelector('.textLayer span')!).color).toBe('rgba(0, 0, 0, 0)');
    });

    it('tells that the document has text', async () => {
      await waitFor('la detección de texto', () => hasText.length > 0);

      expect(hasText).toEqual([true]);
    });

    it('says which word was selected once the selection settles', async () => {
      select('canción');
      expect(words).toEqual([]);   // todavía no: se espera a que deje de cambiar

      await waitFor('la palabra', () => words.length > 0);

      expect(words).toEqual(['canción']);
    });

    it('ignores a selection that is not a word', async () => {
      select('suave y larga');

      await sleep(700);

      expect(words).toEqual([]);
    });

    it('joins a word split by a hyphen at the end of the line', async () => {
      component.page.set(3);
      await waitFor('la tercera página', () => boxOf()!.textContent!.includes('pala-'));
      await waitFor('el texto', () => textReady(boxOf()));

      select('pala');
      await waitFor('la palabra', () => words.length > 0);

      expect(words).toEqual(['palabra']);
    });

    it('finds text in every page, ignoring accents and capitals', async () => {
      const hits: SearchHit[] = [];
      const progress: number[][] = [];
      const summary = await new Promise((resolve) =>
        component.search('cancion', {
          onHits: (batch) => hits.push(...batch),
          onProgress: (done, total) => progress.push([done, total]),
          onDone: resolve
        })
      );

      expect(hits.map((hit) => [hit.label, hit.match])).toEqual([['Página 1', 'canción'], ['Página 3', 'CANCIÓN']]);
      expect(progress.at(-1)).toEqual([3, 3]);
      expect(summary).toEqual({ truncated: false, noText: false });
    });

    it('finds a word the PDF splits in two lines', async () => {
      const hits: SearchHit[] = [];
      await new Promise((resolve) =>
        component.search('palabra', { onHits: (batch) => hits.push(...batch), onProgress: () => undefined, onDone: resolve })
      );

      // En el resultado se lee la palabra entera, sin el guion con que el PDF la parte
      expect(hits.map((hit) => [hit.label, hit.match])).toEqual([['Página 3', 'palabra']]);
    });

    it('goes to the page of a result and marks the text with rectangles', async () => {
      const hits: SearchHit[] = [];
      await new Promise((resolve) =>
        component.search('cancion', { onHits: (batch) => hits.push(...batch), onProgress: () => undefined, onDone: resolve })
      );

      expect(await component.open(hits[1])).toBeTrue();

      expect(component.page()).toBe(3);
      const marks = boxOf()!.querySelectorAll('.pdf-mark');
      expect(marks.length).toBeGreaterThan(0);
      const mark = marks[0] as HTMLElement;
      // El rectángulo cae sobre el texto marcado
      const word = Array.from(boxOf()!.querySelectorAll<HTMLElement>('.textLayer span')).find((s) => s.textContent?.includes('CANCIÓN'))!;
      const wordBox = word.getBoundingClientRect();
      const markBox = mark.getBoundingClientRect();
      expect(markBox.top).toBeLessThan(wordBox.bottom);
      expect(markBox.bottom).toBeGreaterThan(wordBox.top);
      expect(markBox.left).toBeGreaterThanOrEqual(wordBox.left - 1);
    });

    it('clears the marks, and cancelling a search stops it', async () => {
      const hits: SearchHit[] = [];
      await new Promise((resolve) =>
        component.search('cancion', { onHits: (batch) => hits.push(...batch), onProgress: () => undefined, onDone: resolve })
      );
      await component.open(hits[0]);

      (component as any).clearMark();
      expect(boxOf()!.querySelectorAll('.pdf-mark')).toHaveSize(0);

      let done = false;
      component.search('cancion', { onHits: () => undefined, onProgress: () => undefined, onDone: () => (done = true) }).cancel();
      await sleep(300);
      expect(done).toBeFalse();
    });

    it('knows where the reader is and goes back there without marks', async () => {
      expect(component.point()).toEqual({ page: 1 });
      component.page.set(2);
      await sleep(200);

      await component.returnTo({ page: 1 });

      expect(component.page()).toBe(1);
    });

    it('does not open what is not a page of the PDF', async () => {
      expect(await component.open({ id: 1, label: 'x', before: '', match: '', after: '', target: 'epubcfi(/6/2)' })).toBeFalse();
    });

    it('ignores a short query', async () => {
      const summary = await new Promise((resolve) =>
        component.search('a', { onHits: () => undefined, onProgress: () => undefined, onDone: resolve })
      );

      expect(summary).toEqual({ truncated: false, noText: false });
    });

    describe('gestos', () => {
      const swipe = (from: number, to: number) => {
        const target = host().querySelector('div')!;
        const touch = (x: number) => new Touch({ identifier: 1, target, clientX: x, clientY: 100 });
        target.dispatchEvent(new TouchEvent('touchstart', { bubbles: true, changedTouches: [touch(from)] }));
        target.dispatchEvent(new TouchEvent('touchend', { bubbles: true, changedTouches: [touch(to)] }));
      };

      it('turns the page with a swipe', () => {
        swipe(300, 100);

        expect(component.page()).toBe(2);
      });

      it('does not turn the page while text is selected', () => {
        select('canción');

        swipe(300, 100);

        expect(component.page()).toBe(1);
      });
    });
  });

  describe('un PDF escaneado, sin texto', () => {
    beforeEach(async () => {
      await open([[], []]);
    });

    it('says there is no text, and a search says so too', async () => {
      await waitFor('la detección de texto', () => hasText.length > 0);
      expect(hasText).toEqual([false]);

      const summary = await new Promise((resolve) =>
        component.search('cancion', { onHits: () => undefined, onProgress: () => undefined, onDone: resolve })
      );
      expect(summary).toEqual({ truncated: false, noText: true });
    });
  });

  describe('en modo de desplazamiento continuo', () => {
    const PAGES = Array.from({ length: 12 }, (_, i) => [`Texto de la página ${i + 1}.`, 'La canción sigue.']);

    beforeEach(async () => {
      await open(PAGES, { mode: 'scroll', height: 400 });
      await waitFor('la primera página', () => textReady(boxOf(1)));
    });

    it('draws only the pages near the screen', () => {
      expect(boxOf(1)!.querySelector('canvas')).not.toBeNull();
      expect(boxOf(12)!.querySelector('canvas')).toBeNull();
      // Todas tienen su sitio reservado
      expect(host().querySelectorAll('.pdf-page')).toHaveSize(12);
      expect((boxOf(12) as HTMLElement).style.height).not.toBe('');
    });

    it('releases the far pages when scrolling on, and draws the ones that come near', async () => {
      component.page.set(12);

      await waitFor('la última página', () => textReady(boxOf(12)));
      await waitFor('liberar las lejanas', () => boxOf(1)!.childElementCount === 0);

      expect(boxOf(1)!.childElementCount).toBe(0);
      // El recuadro de una página liberada conserva su tamaño: el scroll no salta
      expect((boxOf(1) as HTMLElement).getBoundingClientRect().height).toBeGreaterThan(300);
    });

    it('goes to a result found far away', async () => {
      const hits: SearchHit[] = [];
      await new Promise((resolve) =>
        component.search('pagina 11', { onHits: (batch) => hits.push(...batch), onProgress: () => undefined, onDone: resolve })
      );
      expect(hits.map((hit) => hit.label)).toEqual(['Página 11']);

      expect(await component.open(hits[0])).toBeTrue();

      expect(component.page()).toBe(11);
      expect(boxOf(11)!.querySelectorAll('.pdf-mark').length).toBeGreaterThan(0);
    });
  });
});
