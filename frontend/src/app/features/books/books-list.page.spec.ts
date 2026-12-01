import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, TestRequest, provideHttpClientTesting } from '@angular/common/http/testing';
import { Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { BooksListPage } from './books-list.page';
import { Book } from '../../core/models';
import { environment } from '../../../environments/environment';

const STORAGE_KEY = 'mylibrary-books-sort';
const booksUrl = `${environment.apiUrl}/books`;

const book: Book = {
  id: 1, title: 'Dune', author: 'Herbert', isbn: null, pages: 412, categories: [], sagaId: null,
  sagaName: null, sagaOrder: null, type: 'PHYSICAL', imageUrl: null, imagePath: null,
  description: null, ebookFormat: null, ebookSize: null, createdAt: '', updatedAt: '', session: null
};

const ok = (data: unknown) => ({ success: true, message: 'OK', data, timestamp: '' });
const pageOf = (content: Book[]) =>
  ok({ content, page: 0, size: 12, totalElements: content.length, totalPages: 1, first: true, last: true });

describe('BooksListPage — orden', () => {
  let http: HttpTestingController;
  let harness: RouterTestingHarness;

  beforeEach(async () => {
    localStorage.removeItem(STORAGE_KEY);
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([{ path: 'books', component: BooksListPage }])
      ]
    });
    http = TestBed.inject(HttpTestingController);
    harness = await RouterTestingHarness.create();
  });

  afterEach(() => localStorage.removeItem(STORAGE_KEY));

  async function open(url = '/books'): Promise<TestRequest> {
    await harness.navigateByUrl(url, BooksListPage);
    http.expectOne(`${environment.apiUrl}/categories`).flush(ok([]));
    http.expectOne(`${environment.apiUrl}/sagas`).flush(ok([]));
    return listRequest();
  }

  const listRequest = () => http.expectOne((r) => r.url === booksUrl);
  const element = () => harness.routeNativeElement!;
  const select = () => element().querySelector('#book-sort') as HTMLSelectElement;

  function choose(field: string): void {
    select().value = field;
    select().dispatchEvent(new Event('change'));
  }

  function showTable(request: TestRequest): void {
    request.flush(pageOf([book]));
    (element().querySelector('button[aria-label="Vista tabla"]') as HTMLButtonElement).click();
    harness.detectChanges();
  }

  const header = (label: string) =>
    Array.from(element().querySelectorAll('th')).find((th) => th.textContent?.trim() === label)!;

  it('asks for the newest books first by default', async () => {
    const request = await open();

    expect(request.request.params.get('sort')).toBe('createdAt,desc');
    expect(select().value).toBe('createdAt');
  });

  it('takes the order from the URL over the remembered one', async () => {
    localStorage.setItem(STORAGE_KEY, 'author,asc');

    const request = await open('/books?sort=pages,desc');

    expect(request.request.params.get('sort')).toBe('pages,desc');
    expect(select().value).toBe('pages');
  });

  it('uses the remembered order when the URL has none or a wrong one', async () => {
    localStorage.setItem(STORAGE_KEY, 'author,asc');

    const request = await open('/books?sort=password,asc');

    expect(request.request.params.get('sort')).toBe('author,asc');
  });

  it('reorders from the first page, remembers it and puts it in the URL', async () => {
    (await open('/books?search=du')).flush(pageOf([book]));

    choose('title');

    const request = listRequest();
    expect(request.request.params.get('sort')).toBe('title,asc');
    expect(request.request.params.get('page')).toBe('0');
    expect(request.request.params.get('search')).toBe('du');
    expect(localStorage.getItem(STORAGE_KEY)).toBe('title,asc');
    await harness.fixture.whenStable();
    expect(TestBed.inject(Router).url).toBe('/books?search=du&sort=title,asc');
  });

  it('flips the direction with its button', async () => {
    (await open('/books?sort=title,asc')).flush(pageOf([book]));
    harness.detectChanges();

    const button = element().querySelector('button[aria-label^="Orden ascendente"]') as HTMLButtonElement;
    button.click();

    expect(listRequest().request.params.get('sort')).toBe('title,desc');
  });

  it('sorts from the table headers, marking the active column and keeping the table', async () => {
    showTable(await open('/books?sort=title,asc'));
    expect(header('Título').getAttribute('aria-sort')).toBe('ascending');
    expect(header('Autor').hasAttribute('aria-sort')).toBeFalse();

    const authorButton = header('Autor').querySelector('button')!;
    authorButton.click();
    harness.detectChanges();

    expect(element().contains(authorButton)).withContext('la tabla sigue en pantalla').toBeTrue();
    expect(header('Autor').getAttribute('aria-sort')).toBe('ascending');
    expect(listRequest().request.params.get('sort')).toBe('author,asc');
  });

  it('cancels the previous request when the order changes again', async () => {
    const first = await open();

    choose('title');
    const second = listRequest();
    choose('author');
    const third = listRequest();

    expect(first.cancelled).toBeTrue();
    expect(second.cancelled).toBeTrue();
    expect(third.cancelled).toBeFalse();
  });
});
