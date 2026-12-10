import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { DashboardPage } from './dashboard.page';
import { environment } from '../../../environments/environment';
import { Stats } from '../../core/models';

const emptyStats: Stats = {
  totalBooks: 0,
  booksByStatus: { PENDING: 0, READING: 0, FINISHED: 0 },
  totalPagesRead: 0,
  booksPerMonth: [],
  pagesPerMonth: [],
  avgDaysPerBook: 0,
  ratingDistribution: {},
  activityDays: [],
  booksFinishedThisYear: 0,
  recentlyFinished: []
};

describe('DashboardPage', () => {
  let fixture: ComponentFixture<DashboardPage>;
  let httpMock: HttpTestingController;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [DashboardPage],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])]
    }).compileComponents();

    fixture = TestBed.createComponent(DashboardPage);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => httpMock.verify());

  async function renderAndGetRequest() {
    fixture.detectChanges();
    await fixture.whenStable(); // afterNextRender dispara la carga
    return httpMock.expectOne(`${environment.apiUrl}/stats/dashboard`);
  }

  /** El panel pide en paralelo las estadísticas y los libros en lectura. */
  function flushReadingBooks(titles: string[] = []) {
    const content = titles.map((title, i) => ({ id: i + 1, title, author: 'Autora', pages: null, session: null }));
    const req = httpMock.expectOne(
      (r) => r.url === `${environment.apiUrl}/books` && r.params.get('status') === 'READING'
    );
    // Si las estadísticas fallan, forkJoin cancela esta petición: no hay nada que responder.
    if (!req.cancelled) {
      req.flush({ success: true, message: 'OK', data: { content }, timestamp: '' });
    }
  }

  /** Con libros, el panel pide también las sagas, aparte. */
  function flushSagas(sagas: unknown[] = []) {
    httpMock
      .expectOne(`${environment.apiUrl}/sagas`)
      .flush({ success: true, message: 'OK', data: sagas, timestamp: '' });
  }

  it('shows every book being read, not just the first four', async () => {
    const req = await renderAndGetRequest();
    req.flush({ success: true, message: 'OK', data: emptyStats, timestamp: '' });
    flushReadingBooks(['Uno', 'Dos', 'Tres', 'Cuatro', 'Cinco', 'Seis']);
    fixture.detectChanges();

    const cards = fixture.nativeElement.querySelectorAll('a.card[href^="/books/"]');
    expect(cards.length).toBe(6);
  });

  it('asks for the reading activity apart and shows the streak and the estimated finish', async () => {
    const req = await renderAndGetRequest();
    req.flush({
      success: true,
      message: 'OK',
      data: { ...emptyStats, totalBooks: 1, activityDays: [{ date: '2026-11-30', count: 0 }] },
      timestamp: ''
    });
    flushReadingBooks(['Dune']);
    flushSagas();
    httpMock
      .expectOne((r) => r.url === `${environment.apiUrl}/stats/activity`)
      .flush({
        success: true,
        message: 'OK',
        data: {
          since: '2026-11-01',
          days: [{ date: '2026-11-30', pages: 34.4, read: true, finished: 0 }],
          currentStreak: 3,
          longestStreak: 8,
          paces: [{ bookId: 1, estimatedFinish: '2026-12-20' }]
        },
        timestamp: ''
      });
    fixture.detectChanges();

    const text = fixture.nativeElement.textContent.replace(/\s+/g, ' ');
    expect(text).toContain('Racha actual: 3 días');
    expect(text).toContain('A este ritmo lo terminás el');
    expect(fixture.nativeElement.querySelector('[title*="34 páginas"]')).not.toBeNull();
  });

  it('keeps the panel working when the activity fails', async () => {
    const req = await renderAndGetRequest();
    req.flush({
      success: true,
      message: 'OK',
      data: { ...emptyStats, totalBooks: 1, activityDays: [{ date: '2026-11-30', count: 1 }] },
      timestamp: ''
    });
    flushReadingBooks();
    flushSagas();
    httpMock
      .expectOne((r) => r.url === `${environment.apiUrl}/stats/activity`)
      .flush('boom', { status: 500, statusText: 'Server Error' });
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain('No se pudieron cargar las páginas');
    expect(fixture.nativeElement.querySelector('[title*="1 libro terminado"]')).not.toBeNull();
    expect(fixture.nativeElement.textContent).toContain('Total de libros');
  });

  describe('sagas', () => {
    async function loadPanel(): Promise<void> {
      const req = await renderAndGetRequest();
      req.flush({
        success: true,
        message: 'OK',
        data: { ...emptyStats, totalBooks: 1, activityDays: [{ date: '2026-11-30', count: 0 }] },
        timestamp: ''
      });
      flushReadingBooks();
      httpMock
        .expectOne((r) => r.url === `${environment.apiUrl}/stats/activity`)
        .flush('boom', { status: 500, statusText: 'Server Error' });
    }

    it('suggests the sagas that were started and are not finished', async () => {
      await loadPanel();
      flushSagas([
        {
          id: 1, name: 'Fundación', bookCount: 3, ownedCount: 3, finishedCount: 1, readingCount: 0, covers: [],
          nextBook: { kind: 'NEXT', bookId: 5, title: 'Fundación e Imperio', order: 2 }
        },
        { id: 2, name: 'Completa', bookCount: 2, ownedCount: 2, finishedCount: 2, readingCount: 0, covers: [] }
      ]);
      fixture.detectChanges();

      const text = fixture.nativeElement.textContent.replace(/\s+/g, ' ');
      expect(text).toContain('Seguí tus sagas');
      expect(text).toContain('Fundación');
      expect(text).toContain('Sigue «Fundación e Imperio»');
      expect(text).not.toContain('Completa');
      expect(fixture.nativeElement.querySelector('a[href="/sagas/1"]')).not.toBeNull();
    });

    it('keeps the panel working when the sagas fail', async () => {
      await loadPanel();
      httpMock
        .expectOne(`${environment.apiUrl}/sagas`)
        .flush('boom', { status: 500, statusText: 'Server Error' });
      fixture.detectChanges();

      const text = fixture.nativeElement.textContent;
      expect(text).toContain('Total de libros');
      expect(text).not.toContain('Seguí tus sagas');
    });
  });

  it('shows an error state instead of loading forever when the request fails', async () => {
    const req = await renderAndGetRequest();
    req.flush('boom', { status: 500, statusText: 'Server Error' });
    flushReadingBooks();
    fixture.detectChanges();

    const text = fixture.nativeElement.textContent;
    expect(text).toContain('No se pudieron cargar las estadísticas');
    expect(text).not.toContain('Cargando estadísticas');
  });

  it('retry reloads the stats after a failure', async () => {
    const req = await renderAndGetRequest();
    req.flush('boom', { status: 0, statusText: 'Connection refused' });
    flushReadingBooks();
    fixture.detectChanges();

    const retryButton: HTMLButtonElement = fixture.nativeElement.querySelector('[role="alert"] button');
    retryButton.click();
    fixture.detectChanges();

    httpMock
      .expectOne(`${environment.apiUrl}/stats/dashboard`)
      .flush({ success: true, message: 'OK', data: emptyStats, timestamp: '' });
    flushReadingBooks();
    fixture.detectChanges();

    const text = fixture.nativeElement.textContent;
    expect(text).toContain('Total de libros');
    expect(text).not.toContain('No se pudieron cargar');
  });
});
