import { ComponentFixture, TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, TestRequest, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { environment } from '../../../environments/environment';
import { IsbnLookup } from '../../core/models';
import { ConnectivityService } from '../../core/services/connectivity.service';
import { IsbnFormValues, IsbnLookupComponent, IsbnPatch } from './isbn-lookup.component';

const ISBN = '9788437604947';
const url = `${environment.apiUrl}/isbn/${ISBN}`;
const ok = (data: unknown) => ({ success: true, message: 'OK', data, timestamp: '' });

const found: IsbnLookup = {
  isbn13: ISBN,
  found: true,
  title: 'El año del pingüino',
  author: 'Ana Pérez',
  pages: 493,
  imageUrl: 'https://covers.test/b/id/1-L.jpg',
  description: 'Una novela.',
  source: 'Open Library',
  sourceUrl: 'https://openlibrary.org/books/OL20M'
};

const empty: IsbnFormValues = {
  title: '', author: '', isbn: null, pages: null, imageUrl: null, hasCover: false, description: null
};

describe('IsbnLookupComponent', () => {
  let fixture: ComponentFixture<IsbnLookupComponent>;
  let http: HttpTestingController;
  let online: ReturnType<typeof signal<boolean>>;
  let applied: IsbnPatch[];

  const q = <T extends Element>(selector: string) => fixture.nativeElement.querySelector(selector) as T | null;
  const text = () => (fixture.nativeElement.textContent as string).replace(/\s+/g, ' ');
  const button = (label: string) =>
    (Array.from(fixture.nativeElement.querySelectorAll('button')) as HTMLButtonElement[]).find(
      (b) => b.textContent?.trim() === label
    );

  function setup(current: IsbnFormValues = empty, inputs: { showInput?: boolean; bookId?: number | null } = {}): void {
    TestBed.configureTestingModule({
      imports: [IsbnLookupComponent],
      providers: [
        provideHttpClient(), provideHttpClientTesting(), provideRouter([]),
        { provide: ConnectivityService, useValue: { online } }
      ]
    });
    fixture = TestBed.createComponent(IsbnLookupComponent);
    http = TestBed.inject(HttpTestingController);
    applied = [];
    fixture.componentRef.setInput('current', current);
    for (const [name, value] of Object.entries(inputs)) {
      fixture.componentRef.setInput(name, value);
    }
    fixture.componentInstance.applied.subscribe((patch) => applied.push(patch));
    fixture.detectChanges();
  }

  /** Escribe en el campo propio y pulsa «Buscar». */
  function searchFor(isbn: string): void {
    const input = q<HTMLInputElement>('#isbn-search')!;
    input.value = isbn;
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    button('Buscar')!.click();
    fixture.detectChanges();
  }

  /** Busca el ISBN de prueba y responde. */
  function find(answer: IsbnLookup = found): void {
    searchFor('978-84-376-0494-7');
    http.expectOne(url).flush(ok(answer));
    fixture.detectChanges();
  }

  beforeEach(() => {
    online = signal(true);
  });

  afterEach(() => http.verify());

  it('has its own field and a search button in the form for a new book', () => {
    setup();

    expect(q('h2')?.textContent).toContain('Buscar por ISBN');
    expect(q('#isbn-search')).not.toBeNull();
    expect(button('Buscar')!.disabled).toBeFalse();
  });

  it('refuses what is not an ISBN without asking the server', () => {
    setup();

    searchFor('123');
    expect(q('[role="alert"]')?.textContent).toContain('no es válido');
    expect(q('#isbn-search')?.getAttribute('aria-invalid')).toBe('true');

    searchFor('');
    expect(q('[role="alert"]')?.textContent).toContain('Escribí un ISBN');
    http.expectNone(() => true);
  });

  it('asks for the normalized ISBN, also when it is written as an ISBN-10', () => {
    setup();

    searchFor('843760494X');

    http.expectOne(url).flush(ok(found));
  });

  it('shows what it found and waits while it searches', () => {
    setup();
    searchFor('978-84-376-0494-7');
    const request = http.expectOne(url);
    expect(button('Buscando…')!.disabled).toBeTrue();
    expect(text()).toContain('Buscando el ISBN');

    request.flush(ok(found));
    fixture.detectChanges();

    expect(text()).toContain('El año del pingüino');
    expect(text()).toContain('Ana Pérez');
    expect(text()).toContain('ISBN 9788437604947 · 493 páginas');
    const source = q<HTMLAnchorElement>('a[href="https://openlibrary.org/books/OL20M"]')!;
    expect(source.textContent).toContain('Open Library');
    expect(source.getAttribute('rel')).toBe('noopener noreferrer');
    expect(q<HTMLImageElement>('img')!.getAttribute('src')).toBe('https://covers.test/b/id/1-L.jpg');
    expect(q<HTMLImageElement>('img')!.getAttribute('referrerpolicy')).toBe('no-referrer');
    expect(button('Buscar')!.disabled).toBeFalse();
  });

  it('fills only the empty fields and leaves what the user already wrote', () => {
    setup({ ...empty, title: 'Mi título', pages: 100 });
    find();

    expect(text()).toContain('Ahora: Mi título');
    expect(text()).toContain('Ahora: 100 páginas');
    button('Completar los campos vacíos')!.click();

    expect(applied).toEqual([{
      author: 'Ana Pérez',
      isbn: ISBN,
      imageUrl: 'https://covers.test/b/id/1-L.jpg',
      description: 'Una novela.'
    }]);
  });

  it('replaces a single field only when asked, one by one', () => {
    setup({ ...empty, title: 'Mi título', pages: 100 });
    find();

    button('Reemplazar')!.click();   // el primero es el título
    expect(applied).toEqual([{ title: 'El año del pingüino' }]);

    (q<HTMLButtonElement>('button[aria-label="Reemplazar páginas"]'))!.click();
    expect(applied[1]).toEqual({ pages: 493 });
  });

  it('recognizes what is already the same, whatever the case or the way the ISBN is written', () => {
    setup({
      title: 'EL AÑO DEL PINGÜINO', author: 'ana pérez', isbn: '978-84-376-0494-7', pages: 493,
      imageUrl: 'https://covers.test/b/id/1-L.jpg', hasCover: true, description: 'Una novela.'
    });
    find();

    expect(text().match(/Ya está igual/g)).toHaveSize(6);
    expect(button('Completar los campos vacíos')!.disabled).toBeTrue();
    expect(button('Reemplazar')).toBeUndefined();
  });

  it('treats an uploaded cover as a cover that is already there', () => {
    setup({ ...empty, hasCover: true });
    find();

    expect(text()).toContain('Ahora: Una imagen subida');
    button('Completar los campos vacíos')!.click();
    expect(applied[0].imageUrl).toBeUndefined();
  });

  it('updates the rows once the form has the data', () => {
    setup();
    find();
    expect(text().match(/Se completa/g)).toHaveSize(6);

    fixture.componentRef.setInput('current', {
      ...empty, title: found.title, author: found.author, isbn: ISBN, pages: 493,
      imageUrl: found.imageUrl, description: found.description
    });
    fixture.detectChanges();

    expect(text().match(/Ya está igual/g)).toHaveSize(6);
  });

  it('only offers the rows the service has data for', () => {
    setup();
    find({ isbn13: ISBN, found: true, title: 'Solo el título' });

    expect(q('ul')!.querySelectorAll('li')).toHaveSize(2);   // el título y el ISBN
    expect(text()).toContain('Autor sin datos');
  });

  it('warns when the user already has the book, with a link to it', () => {
    setup();
    find({ ...found, existingBookId: 7 });

    expect(q('[role="alert"]')?.textContent).toContain('Ya tenés este libro');
    expect(q<HTMLAnchorElement>('[role="alert"] a')!.getAttribute('href')).toBe('/books/7');
  });

  it('does not warn about the very book being edited', () => {
    setup(empty, { bookId: 7 });
    find({ ...found, existingBookId: 7 });

    expect(text()).not.toContain('Ya tenés este libro');
  });

  it('says so when the service does not have the ISBN, and offers to keep the ISBN', () => {
    setup();
    find({ isbn13: ISBN, found: false });

    expect(text()).toContain('No encontramos este ISBN');
    button('Usar este ISBN')!.click();
    expect(applied).toEqual([{ isbn: ISBN }]);
  });

  it('does not offer to keep an ISBN that is already in the form', () => {
    setup({ ...empty, isbn: '978-84-376-0494-7' });
    find({ isbn13: ISBN, found: false });

    expect(button('Usar este ISBN')).toBeUndefined();
  });

  it('warns about a duplicate even when the service does not know the book', () => {
    setup();
    find({ isbn13: ISBN, found: false, existingBookId: 3 });

    expect(text()).toContain('Ya tenés este libro');
  });

  it('shows the message of the server when the search fails', () => {
    setup();
    searchFor('978-84-376-0494-7');

    http.expectOne(url).flush({ success: false, message: 'La búsqueda por ISBN no está disponible ahora.' },
      { status: 502, statusText: 'Bad Gateway' });
    fixture.detectChanges();

    expect(q('[role="alert"]')?.textContent).toContain('no está disponible ahora');
    expect(button('Buscar')!.disabled).toBeFalse();
    expect(q('ul')).toBeNull();
  });

  it('explains too many searches in a row, and a lost connection', () => {
    setup();
    searchFor('978-84-376-0494-7');
    http.expectOne(url).flush({ success: false, message: 'Hiciste muchas búsquedas seguidas.' },
      { status: 429, statusText: 'Too Many Requests' });
    fixture.detectChanges();
    expect(q('[role="alert"]')?.textContent).toContain('muchas búsquedas seguidas');

    button('Buscar')!.click();
    http.expectOne(url).error(new ProgressEvent('error'), { status: 0 });
    fixture.detectChanges();
    expect(q('[role="alert"]')?.textContent).toContain('No hay conexión con el servidor');
  });

  it('does not search without a connection and says why', () => {
    online.set(false);
    setup();

    expect(button('Buscar')!.disabled).toBeTrue();
    expect(text()).toContain('Sin conexión');
    fixture.componentInstance.search(ISBN);
    http.expectNone(() => true);
  });

  it('is only the result, without field or heading, when the form of an edited book drives it', () => {
    setup(empty, { showInput: false });
    expect(q('#isbn-search')).toBeNull();
    expect(q('h2')).toBeNull();
    expect(q('ul')).toBeNull();

    fixture.componentInstance.search('978-84-376-0494-7');
    http.expectOne(url).flush(ok(found));
    fixture.detectChanges();

    expect(text()).toContain('El año del pingüino');
    expect(q('#isbn-search')).toBeNull();
  });

  it('says what is wrong when the edited book has no usable ISBN', () => {
    setup(empty, { showInput: false });

    fixture.componentInstance.search('');
    fixture.detectChanges();
    expect(text()).toContain('Escribí un ISBN para buscar');

    fixture.componentInstance.search('1234');
    fixture.detectChanges();
    expect(text()).toContain('no es válido');
    http.expectNone(() => true);
  });

  it('drops the answer of a search that was replaced by a newer one', () => {
    setup(empty, { showInput: false });
    const component = fixture.componentInstance;

    component.search(ISBN);
    const first: TestRequest = http.expectOne(url);
    component.search('9780306406157');
    const second = http.expectOne(`${environment.apiUrl}/isbn/9780306406157`);

    expect(first.cancelled).toBeTrue();
    second.flush(ok({ ...found, isbn13: '9780306406157', title: 'El segundo' }));
    fixture.detectChanges();
    expect(text()).toContain('El segundo');
  });

  it('closes the result with «Descartar»', () => {
    setup();
    find();

    button('Descartar')!.click();
    fixture.detectChanges();

    expect(q('ul')).toBeNull();
    expect(text()).not.toContain('El año del pingüino');
  });

  it('hides a cover that cannot be loaded instead of showing a broken image', () => {
    setup();
    find();

    q<HTMLImageElement>('img')!.dispatchEvent(new Event('error'));
    fixture.detectChanges();

    expect(q('img')).toBeNull();
    expect(text()).toContain('El año del pingüino');
  });

  it('announces the result for screen readers', () => {
    setup();
    find();

    expect(q('p.sr-only[role="status"]')?.textContent).toContain('Encontramos «El año del pingüino»');
  });
});
