import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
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
});
