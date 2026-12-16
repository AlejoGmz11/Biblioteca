import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Router, provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { ReaderPage } from './reader.page';
import { Book, ReadingSession, ReadingStatus } from '../../core/models';
import { BookService } from '../../core/services/book.service';
import { EbookCacheService } from '../../core/services/ebook-cache.service';
import { ReadingSyncService } from '../../core/services/reading-sync.service';
import { localDay } from '../../core/utils/local-date';
import { environment } from '../../../environments/environment';

function book(format: 'PDF' | 'EPUB'): Book {
  return {
    id: 1, title: 'Dune', author: 'Herbert', isbn: null, pages: null, categories: [],
    sagaId: null, sagaName: null, sagaOrder: null, type: 'DIGITAL', imageUrl: null, imagePath: null,
    description: null, ebookFormat: format, ebookSize: 10, createdAt: '', updatedAt: '', session: null
  };
}

/** Pie de progreso estilo Apple Books: página X de N, restantes del capítulo y porcentaje. */
describe('ReaderPage — pie de progreso', () => {
  let fixture: ComponentFixture<ReaderPage>;
  let cmp: any;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [ReaderPage],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])]
    }).compileComponents();
    fixture = TestBed.createComponent(ReaderPage);
    fixture.componentRef.setInput('id', '1');
    cmp = fixture.componentInstance;
  });

  afterEach(() => {
    // La página pide el libro al iniciarse; no es objeto de este test
    TestBed.inject(HttpTestingController).match(() => true).forEach((r) => r.flush(null, { status: 500, statusText: 'x' }));
  });

  describe('PDF', () => {
    beforeEach(() => {
      cmp.book.set(book('PDF'));
      cmp.totalPages.set(10);
    });

    it('shows real pages and percentage', () => {
      cmp.page.set(4);
      expect(cmp.pageLabel()).toBe('Página 4 de 10');
      expect(cmp.progressPercent()).toBe(40);
    });

    it('without outline counts pages to the end of the book', () => {
      cmp.page.set(7);
      expect(cmp.chapterLeftLabel()).toBe('Quedan 3 páginas para terminar');
      cmp.page.set(10);
      expect(cmp.chapterLeftLabel()).toBe('Última página');
    });

    it('with outline counts pages left in the current chapter', () => {
      cmp.pdfChapters.set([{ title: 'Cap 1', page: 1 }, { title: 'Cap 2', page: 5 }, { title: 'Cap 3', page: 8 }]);
      cmp.page.set(2);
      expect(cmp.chapterLeftLabel()).toBe('Quedan 2 páginas en este capítulo');
      cmp.page.set(4);
      expect(cmp.chapterLeftLabel()).toBe('Última página del capítulo');
      cmp.page.set(7);
      expect(cmp.chapterLeftLabel()).toBe('Última página del capítulo');
      cmp.page.set(9);
      expect(cmp.chapterLeftLabel()).toBe('Queda 1 página en este capítulo');
    });
  });

  describe('guardado del avance', () => {
    let save: jasmine.Spy;

    beforeEach(() => {
      save = spyOn(TestBed.inject(ReadingSyncService), 'save').and.resolveTo();
    });

    it('does not save anything just by opening a book', () => {
      cmp.book.set(book('PDF'));
      cmp.openedPage = 4;

      cmp.onPdfPage(4);
      fixture.destroy();

      expect(save).not.toHaveBeenCalled();
    });

    it('saves each new position once, also when going back', () => {
      cmp.book.set(book('PDF'));
      cmp.openedPage = 4;

      cmp.onPdfPage(5);
      cmp.flush();
      cmp.flush();
      cmp.onPdfPage(4);
      cmp.flush();

      expect(save.calls.allArgs()).toEqual([
        [1, { currentPage: 5 }],
        [1, { currentPage: 4 }]
      ]);
    });

    it('saves the EPUB location when leaving, without waiting for the pause', () => {
      cmp.book.set(book('EPUB'));

      cmp.onLocation('epubcfi(/6/4!/4/2)');
      fixture.destroy();

      expect(save).toHaveBeenCalledOnceWith(1, { ebookLocation: 'epubcfi(/6/4!/4/2)' });
    });
  });

  describe('al abrir', () => {
    let readCopy: jasmine.Spy;

    async function openAndFailWith(status: number): Promise<void> {
      spyOn(TestBed.inject(ReadingSyncService), 'flush').and.resolveTo();
      readCopy = spyOn(TestBed.inject(EbookCacheService), 'get').and.resolveTo(null);
      await cmp.load();
      TestBed.inject(HttpTestingController)
        .expectOne(`${environment.apiUrl}/books/1`)
        .flush(null, { status, statusText: 'x' });
      await Promise.resolve();
    }

    it('does not fall back to the saved copy when the book is not found', async () => {
      await openAndFailWith(404);

      expect(readCopy).not.toHaveBeenCalled();
      expect(cmp.error()).toBe('No encontramos este libro');
    });

    it('looks for the saved copy when the server cannot be reached', async () => {
      await openAndFailWith(504);

      expect(readCopy).toHaveBeenCalledOnceWith(1);
    });
  });

  describe('lectura', () => {
    let time: number;
    let record: jasmine.Spy;
    let update: jasmine.Spy;

    const session = (status: ReadingStatus): ReadingSession => ({
      id: 1, bookId: 1, status, startDate: null, endDate: null, rating: null, notes: null,
      currentPage: null, ebookLocation: null, readNumber: 1, createdAt: ''
    });
    const open = (status: ReadingStatus) => {
      cmp.book.set({ ...book('PDF'), session: session(status) });
      cmp.totalPages.set(10);
    };

    beforeEach(() => {
      time = Date.now();
      spyOn(Date, 'now').and.callFake(() => time);
      record = spyOn(TestBed.inject(ReadingSyncService), 'recordReading').and.resolveTo();
      update = spyOn(TestBed.inject(BookService), 'updateSession').and.callFake((_id, patch) =>
        of(session(patch.status!))
      );
    });

    it('queues what was read and moves a pending book to reading', () => {
      open('PENDING');

      cmp.onScreen({ from: 0, to: 0.1 }, false);
      time += 6000;
      cmp.onScreen({ from: 0.1, to: 0.2 }, false);
      cmp.sendReading();

      expect(update).toHaveBeenCalledOnceWith(1, { status: 'READING', localDate: localDay() });
      expect(cmp.notice()).toBe('started');
      expect(record).toHaveBeenCalledOnceWith([
        jasmine.objectContaining({ bookId: 1, readNumber: 1, from: 0, to: 0.1, source: 'READER', sourcePages: 10 })
      ]);
    });

    it('leaves a pending book alone when pages are just flipped', () => {
      open('PENDING');

      cmp.onScreen({ from: 0, to: 0.1 }, false);
      time += 1000;
      cmp.onScreen({ from: 0.1, to: 0.2 }, false);
      cmp.sendReading();

      expect(update).not.toHaveBeenCalled();
      expect(record).not.toHaveBeenCalled();
    });

    it('also moves it to reading after a minute on the same page', () => {
      open('PENDING');
      cmp.onScreen({ from: 0, to: 0.1 }, false);
      time += 60_000;

      cmp.onReadingTick();

      expect(update).toHaveBeenCalledTimes(1);
    });

    it('does not change a pending book just because it was left on its first page', () => {
      open('PENDING');
      cmp.onScreen({ from: 0, to: 0.1 }, false);
      time += 6000;

      fixture.destroy();

      expect(update).not.toHaveBeenCalled();
      expect(record).toHaveBeenCalledTimes(1);
    });

    it('can undo the move to reading', () => {
      open('PENDING');
      cmp.onScreen({ from: 0, to: 0.1 }, false);
      time += 6000;
      cmp.onScreen({ from: 0.1, to: 0.2 }, false);

      cmp.undoStart();
      time += 6000;
      cmp.onReadingTick();

      expect(update.calls.allArgs().map(([, patch]) => patch.status)).toEqual(['READING', 'PENDING']);
      expect(cmp.notice()).toBeNull();
    });

    it('offers to mark the book as finished at the end, once', () => {
      open('READING');

      cmp.onScreen({ from: 0.9, to: 1 }, true);
      expect(cmp.notice()).toBe('end');
      cmp.markFinished();
      cmp.onScreen({ from: 0.8, to: 0.9 }, false);
      cmp.onScreen({ from: 0.9, to: 1 }, true);

      expect(update).toHaveBeenCalledOnceWith(1, { status: 'FINISHED', localDate: localDay() });
      expect(cmp.notice()).toBeNull();
    });

    it('does not offer it for a finished book', () => {
      open('FINISHED');

      cmp.onScreen({ from: 0.9, to: 1 }, true);

      expect(cmp.notice()).toBeNull();
    });

    it('saves the progress and the read number with the position', () => {
      const save = spyOn(TestBed.inject(ReadingSyncService), 'save').and.resolveTo();
      open('READING');
      cmp.page.set(5);

      cmp.onPdfPage(5);
      cmp.flush();

      expect(save).toHaveBeenCalledOnceWith(1, { currentPage: 5, progress: 0.5, readNumber: 1 });
    });
  });

  describe('EPUB', () => {
    beforeEach(() => cmp.book.set(book('EPUB')));

    it('waits for locations before showing the page count', () => {
      cmp.epubProgress.set({ page: null, totalPages: null, percentage: null, chapterPage: 1, chapterTotal: 8 });
      expect(cmp.pageLabel()).toBe('Calculando páginas…');
      expect(cmp.progressPercent()).toBeNull();
      expect(cmp.chapterLeftLabel()).toBe('Quedan 7 páginas en este capítulo');
    });

    it('uses virtual pages and chapter screens once available', () => {
      cmp.epubProgress.set({ page: 19, totalPages: 27, percentage: 69, chapterPage: 8, chapterTotal: 8 });
      expect(cmp.pageLabel()).toBe('Página 19 de 27');
      expect(cmp.progressPercent()).toBe(69);
      expect(cmp.chapterLeftLabel()).toBe('Última página del capítulo');
    });
  });

  describe('panel lateral', () => {
    const labelled = (label: string) =>
      fixture.nativeElement.querySelector(`button[aria-label="${label}"]`) as HTMLButtonElement | null;
    const key = (init: KeyboardEventInit) => new KeyboardEvent('keydown', { cancelable: true, ...init });

    beforeEach(() => {
      cmp.book.set(book('EPUB'));
      cmp.data.set(new ArrayBuffer(8));
      fixture.detectChanges();
    });

    it('has index, search and dictionary in the bar, each opening its own tab and closing the panel on a second click', () => {
      expect(cmp.panel()).toBeNull();

      labelled('Buscar en el libro')!.click();
      fixture.detectChanges();
      expect(cmp.panel()).toBe('search');
      expect(labelled('Buscar en el libro')!.getAttribute('aria-pressed')).toBe('true');

      labelled('Diccionario')!.click();
      expect(cmp.panel()).toBe('dictionary');

      labelled('Diccionario')!.click();
      expect(cmp.panel()).toBeNull();

      labelled('Índice')!.click();
      expect(cmp.panel()).toBe('toc');
    });

    it('comes back to the last tab it was on', () => {
      cmp.openPanel('dictionary', false);
      cmp.closePanel();

      expect(cmp.panel()).toBeNull();
      expect(cmp.activeTab()).toBe('dictionary');
    });

    it('keeps the panel mounted, hidden while closed, so the search does not lose its results', () => {
      fixture.detectChanges();
      const wrapper = fixture.nativeElement.querySelector('#reader-panel') as HTMLElement;
      expect(wrapper.classList).toContain('hidden');
      expect(wrapper.querySelector('app-reader-search')).not.toBeNull();

      cmp.openPanel('search', false);
      fixture.detectChanges();

      expect(wrapper.classList).not.toContain('hidden');
      expect(wrapper.querySelector('#reader-tabpanel-dictionary')!.classList).toContain('hidden');
      expect(wrapper.querySelector('#reader-tabpanel-search')!.classList).not.toContain('hidden');
    });

    it('opens the search with Ctrl+F and keeps the browser from searching the page', () => {
      const event = key({ key: 'f', ctrlKey: true });

      cmp.onKeydown(event);

      expect(event.defaultPrevented).toBeTrue();
      expect(cmp.panel()).toBe('search');
    });

    it('leaves Ctrl+F to the browser while the book is not open yet', () => {
      cmp.data.set(null);
      const event = key({ key: 'F', metaKey: true });

      cmp.onKeydown(event);

      expect(event.defaultPrevented).toBeFalse();
      expect(cmp.panel()).toBeNull();
    });

    it('closes the menu, then the panel, then leaves the reader with Escape', () => {
      const navigate = spyOn(TestBed.inject(Router), 'navigate').and.resolveTo(true);
      cmp.openPanel('search', false);
      cmp.moreOpen.set(true);

      cmp.onKeydown(key({ key: 'Escape' }));
      expect(cmp.moreOpen()).toBeFalse();
      expect(cmp.panel()).toBe('search');

      cmp.onKeydown(key({ key: 'Escape' }));
      expect(cmp.panel()).toBeNull();
      expect(navigate).not.toHaveBeenCalled();

      cmp.onKeydown(key({ key: 'Escape' }));
      expect(navigate).toHaveBeenCalledOnceWith(['/books', '1']);
    });

    it('opens the dictionary when a word is selected in the book, without stealing the cursor', () => {
      cmp.lookupWord('canción');

      expect(cmp.panel()).toBe('dictionary');
      expect(cmp.dictRequest()).toEqual(jasmine.objectContaining({ word: 'canción' }));
    });

    it('has an index tab for an EPUB, and for a PDF only when it has an outline', () => {
      expect(cmp.tabs()).toEqual(['toc', 'search', 'dictionary']);
      expect(labelled('Índice')).not.toBeNull();

      cmp.book.set(book('PDF'));
      fixture.detectChanges();
      expect(cmp.tabs()).toEqual(['search', 'dictionary']);
      expect(labelled('Índice')).toBeNull();

      cmp.pdfChapters.set([{ title: 'Cap 1', page: 1 }, { title: 'Cap 2', page: 5 }]);
      fixture.detectChanges();
      expect(cmp.tabs()).toEqual(['toc', 'search', 'dictionary']);
      expect(cmp.tocItems()).toEqual([
        { label: 'Cap 1', level: 0, key: 1 }, { label: 'Cap 2', level: 0, key: 5 }
      ]);
    });

    it('marks the PDF chapter that holds the current page', () => {
      cmp.book.set(book('PDF'));
      cmp.pdfChapters.set([{ title: 'Cap 1', page: 1 }, { title: 'Cap 2', page: 5 }, { title: 'Cap 3', page: 8 }]);

      cmp.page.set(4);
      expect(cmp.currentTocIndex()).toBe(0);
      cmp.page.set(5);
      expect(cmp.currentTocIndex()).toBe(1);
      cmp.page.set(10);
      expect(cmp.currentTocIndex()).toBe(2);
    });

    it('goes to a PDF page or an EPUB chapter from the index', () => {
      cmp.book.set(book('PDF'));
      cmp.totalPages.set(10);
      cmp.goToTocItem({ label: 'Cap 2', level: 0, key: 5 });
      expect(cmp.page()).toBe(5);

      cmp.book.set(book('EPUB'));
      const goTo = jasmine.createSpy('goTo').and.resolveTo(true);
      cmp.epub = () => ({ goTo });
      cmp.goToTocItem({ label: 'Cap 1', level: 0, key: 'c1.xhtml' });
      expect(goTo).toHaveBeenCalledOnceWith('c1.xhtml');
    });

    it('moves the less used controls to a «Más» menu on small screens', () => {
      expect(fixture.nativeElement.querySelector('[role="menu"]')).toBeNull();

      labelled('Más opciones')!.click();
      fixture.detectChanges();

      const menu = fixture.nativeElement.querySelector('[role="menu"]') as HTMLElement;
      expect(menu.textContent).toContain('Tamaño de letra');
      expect(menu.textContent).toMatch(/Activar modo (claro|oscuro)/);
      expect(menu.textContent).toContain('Descargar archivo');
    });

    it('shows the zoom in that menu for a PDF', () => {
      cmp.book.set(book('PDF'));
      cmp.moreOpen.set(true);
      fixture.detectChanges();

      const menu = fixture.nativeElement.querySelector('[role="menu"]') as HTMLElement;
      expect(menu.textContent).toContain('Zoom');
      expect(menu.textContent).not.toContain('Tamaño de letra');
    });
  });

  describe('buscar y modo exploración', () => {
    let save: jasmine.Spy;
    let searcher: {
      point: jasmine.Spy; open: jasmine.Spy; returnTo: jasmine.Spy; search: jasmine.Spy;
    };
    const hit = (target: string | { page: number; index: number }) => ({
      id: 1, label: 'Capítulo 1', before: '', match: 'canción', after: '', target
    });
    const session = (status: ReadingStatus): ReadingSession => ({
      id: 1, bookId: 1, status, startDate: null, endDate: null, rating: null, notes: null,
      currentPage: null, ebookLocation: null, readNumber: 1, createdAt: ''
    });
    let time: number;

    beforeEach(() => {
      time = Date.now();
      spyOn(Date, 'now').and.callFake(() => time);
      save = spyOn(TestBed.inject(ReadingSyncService), 'save').and.resolveTo();
      spyOn(TestBed.inject(ReadingSyncService), 'recordReading').and.resolveTo();
      searcher = {
        point: jasmine.createSpy('point').and.returnValue({ cfi: 'epubcfi(/6/2!/4/2)' }),
        open: jasmine.createSpy('open').and.resolveTo(true),
        returnTo: jasmine.createSpy('returnTo').and.resolveTo(),
        search: jasmine.createSpy('search')
      };
      cmp.searcher = () => searcher;
    });

    describe('en un EPUB', () => {
      beforeEach(() => cmp.book.set({ ...book('EPUB'), session: session('READING') }));

      it('does not count a result as reading, nor save it, nor suggest finishing the book', async () => {
        await cmp.onHit(hit('epubcfi(/6/20!/4/2)'));
        expect(cmp.exploring()).toBeTrue();

        // Llega el avance de la nueva ubicación, aunque sea el final del libro
        cmp.onEpubProgress({ page: 9, totalPages: 9, percentage: 100, chapterPage: 1, chapterTotal: 1, span: { from: 0.9, to: 1 }, atEnd: true });
        time += 10_000;
        cmp.onReadingTick();
        cmp.flush();

        expect(save).not.toHaveBeenCalled();
        expect(cmp.tracker.hasRead).toBeFalse();
        expect(cmp.notice()).toBeNull();
        expect(searcher.open).toHaveBeenCalledOnceWith(hit('epubcfi(/6/20!/4/2)'));
      });

      it('remembers where you were only the first time, however many results are opened', async () => {
        await cmp.onHit(hit('epubcfi(/6/20!/4/2)'));
        searcher.point.and.returnValue({ cfi: 'epubcfi(/6/30!/4/2)' });
        await cmp.onHit(hit('epubcfi(/6/40!/4/2)'));

        expect(searcher.point).toHaveBeenCalledTimes(1);
        await cmp.backToWhereIWas();
        expect(searcher.returnTo).toHaveBeenCalledOnceWith({ cfi: 'epubcfi(/6/2!/4/2)' });
      });

      it('goes back to where you were without saving anything', async () => {
        await cmp.onHit(hit('epubcfi(/6/20!/4/2)'));

        await cmp.backToWhereIWas();
        cmp.flush();

        expect(cmp.exploring()).toBeFalse();
        expect(save).not.toHaveBeenCalled();
      });

      it('keeps reading from the result when the page is turned: the new position is saved', async () => {
        await cmp.onHit(hit('epubcfi(/6/20!/4/2)'));

        cmp.onLocation('epubcfi(/6/20!/4/4)');
        cmp.flush();

        expect(cmp.exploring()).toBeFalse();
        expect(save).toHaveBeenCalledOnceWith(1, { ebookLocation: 'epubcfi(/6/20!/4/4)', readNumber: 1 });
      });

      it('keeps reading from the result with the button: saves it and starts counting', async () => {
        await cmp.onHit(hit('epubcfi(/6/20!/4/2)'));
        searcher.point.and.returnValue({ cfi: 'epubcfi(/6/20!/4/2)' });
        cmp.onEpubProgress({ page: 5, totalPages: 9, percentage: 50, chapterPage: 1, chapterTotal: 1, span: { from: 0.5, to: 0.6 }, atEnd: false });

        cmp.keepReadingHere();
        cmp.flush();
        time += 6000;
        cmp.onReadingTick();

        expect(cmp.exploring()).toBeFalse();
        expect(save).toHaveBeenCalledOnceWith(1, jasmine.objectContaining({ ebookLocation: 'epubcfi(/6/20!/4/2)' }));
        expect(cmp.tracker.hasRead).toBeTrue();
      });

      it('shows the bar while exploring, with both ways out', async () => {
        cmp.data.set(new ArrayBuffer(8));
        await cmp.onHit(hit('epubcfi(/6/20!/4/2)'));
        fixture.detectChanges();

        const bar = fixture.nativeElement.querySelector('app-explore-bar') as HTMLElement;
        expect(bar.textContent).toContain('Volver a donde estabas');
        expect(bar.textContent).toContain('Seguir leyendo aquí');

        cmp.keepReadingHere();
        fixture.detectChanges();
        expect(fixture.nativeElement.querySelector('app-explore-bar')).toBeNull();
      });

      it('moves the panel out of the way on small screens so the result can be seen, and not on wide ones', async () => {
        const wide = spyOn(window, 'matchMedia').and.returnValue({ matches: true } as MediaQueryList);
        cmp.openPanel('search', false);
        await cmp.onHit(hit('epubcfi(/6/20!/4/2)'));
        expect(cmp.panel()).toBe('search');

        wide.and.returnValue({ matches: false } as MediaQueryList);
        await cmp.onHit(hit('epubcfi(/6/22!/4/2)'));
        expect(cmp.panel()).toBeNull();
      });

      it('does nothing without a viewer to search with', async () => {
        cmp.searcher = () => null;

        await cmp.onHit(hit('epubcfi(/6/20!/4/2)'));

        expect(cmp.exploring()).toBeFalse();
      });
    });

    describe('en un PDF', () => {
      beforeEach(() => {
        cmp.book.set({ ...book('PDF'), session: session('READING') });
        cmp.totalPages.set(10);
        cmp.openedPage = 2;
        cmp.page.set(2);
        fixture.detectChanges();
        searcher.point.and.returnValue({ page: 2 });
        searcher.open.and.callFake(async (found: { target: { page: number } }) => {
          cmp.page.set(found.target.page);
          fixture.detectChanges();
          return true;
        });
      });

      it('jumping to the page of a result is not moving: nothing is saved or counted', async () => {
        await cmp.onHit(hit({ page: 7, index: 0 }));
        time += 10_000;
        cmp.flush();

        expect(cmp.page()).toBe(7);
        expect(cmp.exploring()).toBeTrue();
        expect(save).not.toHaveBeenCalled();
        expect(cmp.tracker.hasRead).toBeFalse();
      });

      it('turning to another page keeps reading from there', async () => {
        await cmp.onHit(hit({ page: 7, index: 0 }));

        cmp.page.set(8);
        fixture.detectChanges();
        cmp.flush();

        expect(cmp.exploring()).toBeFalse();
        expect(save).toHaveBeenCalledOnceWith(1, jasmine.objectContaining({ currentPage: 8 }));
      });

      it('goes back to the page where you were', async () => {
        await cmp.onHit(hit({ page: 7, index: 0 }));
        searcher.returnTo.and.callFake(async (point: { page: number }) => {
          cmp.page.set(point.page);
          fixture.detectChanges();
        });

        await cmp.backToWhereIWas();
        cmp.flush();

        expect(cmp.page()).toBe(2);
        expect(cmp.exploring()).toBeFalse();
        expect(save).not.toHaveBeenCalled();
      });

      it('keeps reading from the result page with the button', async () => {
        await cmp.onHit(hit({ page: 7, index: 0 }));

        cmp.keepReadingHere();
        cmp.flush();

        expect(save).toHaveBeenCalledOnceWith(1, jasmine.objectContaining({ currentPage: 7 }));
        expect(cmp.exploring()).toBeFalse();
      });
    });
  });
});
