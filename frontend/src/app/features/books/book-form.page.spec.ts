import { ComponentFixture, TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { environment } from '../../../environments/environment';
import { Book, IsbnLookup } from '../../core/models';
import { ConnectivityService } from '../../core/services/connectivity.service';
import { BookFormPage } from './book-form.page';

const api = environment.apiUrl;
const ok = (data: unknown) => ({ success: true, message: 'OK', data, timestamp: '' });

const found: IsbnLookup = {
  isbn13: '9788437604947',
  found: true,
  title: 'El año del pingüino',
  author: 'Ana Pérez',
  pages: 493,
  imageUrl: 'https://covers.test/b/id/1-L.jpg',
  description: 'Una novela.',
  source: 'Open Library',
  sourceUrl: 'https://openlibrary.org/books/OL20M'
};

const stored = {
  id: 5, title: 'Dune', author: 'Herbert', isbn: '9780306406157', pages: 412, categories: [],
  sagaId: null, sagaName: null, sagaOrder: null, type: 'PHYSICAL', imageUrl: null, imagePath: 'mia.jpg',
  description: null, ebookFormat: null, ebookSize: null, createdAt: '', updatedAt: '', session: null
} as Book;

describe('BookFormPage: búsqueda por ISBN', () => {
  let fixture: ComponentFixture<BookFormPage>;
  let http: HttpTestingController;
  let online: ReturnType<typeof signal<boolean>>;

  const q = <T extends Element>(selector: string) => fixture.nativeElement.querySelector(selector) as T | null;
  const field = (id: string) => q<HTMLInputElement | HTMLTextAreaElement>(`#${id}`)!;
  const text = () => (fixture.nativeElement.textContent as string).replace(/\s+/g, ' ');
  const button = (label: string) =>
    (Array.from(fixture.nativeElement.querySelectorAll('button')) as HTMLButtonElement[]).find(
      (b) => b.textContent?.trim() === label
    );

  async function open(id?: string): Promise<void> {
    TestBed.configureTestingModule({
      imports: [BookFormPage],
      providers: [
        provideHttpClient(), provideHttpClientTesting(), provideRouter([{ path: '**', children: [] }]),
        { provide: ConnectivityService, useValue: { online } }
      ]
    });
    fixture = TestBed.createComponent(BookFormPage);
    http = TestBed.inject(HttpTestingController);
    if (id) {
      fixture.componentRef.setInput('id', id);
    }
    fixture.detectChanges();
    http.expectOne(`${api}/categories`).flush(ok([]));
    http.expectOne(`${api}/sagas`).flush(ok([]));
    await fixture.whenStable();
    if (id) {
      http.expectOne(`${api}/books/${id}`).flush(ok(stored));
    }
    fixture.detectChanges();
  }

  function type(id: string, value: string): void {
    const input = field(id);
    input.value = value;
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
  }

  /** Busca desde el bloque del alta y responde. */
  function searchByIsbn(answer: IsbnLookup = found): void {
    type('isbn-search', '978-84-376-0494-7');
    button('Buscar')!.click();
    http.expectOne(`${api}/isbn/9788437604947`).flush(ok(answer));
    fixture.detectChanges();
  }

  beforeEach(() => {
    online = signal(true);
  });

  afterEach(() => http.verify());

  describe('al añadir un libro', () => {
    beforeEach(() => open());

    it('puts the search by ISBN first, above the import and the form', () => {
      const headings = Array.from(fixture.nativeElement.querySelectorAll('h2')).map((h) => (h as HTMLElement).textContent?.trim());

      expect(headings.slice(0, 2)).toEqual(['Buscar por ISBN', 'Importar desde un PDF o EPUB']);
      expect(button('Buscar')).toBeDefined();
    });

    it('fills the empty fields from the search and keeps what was typed', () => {
      type('title', 'Mi título');
      searchByIsbn();

      button('Completar los campos vacíos')!.click();
      fixture.detectChanges();

      expect(field('title').value).toBe('Mi título');
      expect(field('author').value).toBe('Ana Pérez');
      expect(field('isbn').value).toBe('9788437604947');
      expect(field('pages').value).toBe('493');
      expect(field('imageUrl').value).toBe('https://covers.test/b/id/1-L.jpg');
      expect(field('description').value).toBe('Una novela.');
      // Y lo ya escrito se ofrece reemplazar, pero no se reemplaza solo
      expect(text()).toContain('Ahora: Mi título');
    });

    it('replaces a field when asked and then sees it as equal', () => {
      type('title', 'Mi título');
      searchByIsbn();

      button('Reemplazar')!.click();
      fixture.detectChanges();

      expect(field('title').value).toBe('El año del pingüino');
      expect(text()).not.toContain('Ahora: Mi título');
    });

    it('keeps only the ISBN when the service does not know the book', () => {
      searchByIsbn({ isbn13: '9788437604947', found: false });

      button('Usar este ISBN')!.click();
      fixture.detectChanges();

      expect(field('isbn').value).toBe('9788437604947');
      expect(field('title').value).toBe('');
    });

    it('disables the search without a connection and explains it', () => {
      online.set(false);
      fixture.detectChanges();

      expect(button('Buscar')!.disabled).toBeTrue();
      expect(text()).toContain('Sin conexión: la búsqueda por ISBN necesita internet');
    });

    it('creates the book with what was applied', () => {
      searchByIsbn();
      button('Completar los campos vacíos')!.click();
      fixture.detectChanges();

      button('Crear libro')!.click();

      const request = http.expectOne(`${api}/books`);
      expect(request.request.method).toBe('POST');
      expect(request.request.body).toEqual(jasmine.objectContaining({
        title: 'El año del pingüino', author: 'Ana Pérez', isbn: '9788437604947', pages: 493,
        imageUrl: 'https://covers.test/b/id/1-L.jpg', description: 'Una novela.'
      }));
      request.flush(ok(stored));
    });
  });

  describe('al editar un libro', () => {
    beforeEach(() => open('5'));

    it('has a button next to the ISBN field and no search field of its own', () => {
      expect(q('#isbn-search')).toBeNull();
      expect(field('isbn').value).toBe('9780306406157');
      expect(button('Buscar')).toBeDefined();
    });

    it('searches the ISBN of the form and offers to replace the data one field at a time', () => {
      button('Buscar')!.click();
      http.expectOne(`${api}/isbn/9780306406157`).flush(ok({ ...found, isbn13: '9780306406157' }));
      fixture.detectChanges();

      expect(text()).toContain('Ahora: Dune');
      expect(text()).toContain('Ahora: Herbert');
      (q<HTMLButtonElement>('button[aria-label="Reemplazar páginas"]'))!.click();
      fixture.detectChanges();

      expect(field('pages').value).toBe('493');
      expect(field('title').value).toBe('Dune');
    });

    it('does not warn that the book being edited is a duplicate of itself, but does for another one', () => {
      button('Buscar')!.click();
      http.expectOne(`${api}/isbn/9780306406157`).flush(ok({ ...found, isbn13: '9780306406157', existingBookId: 5 }));
      fixture.detectChanges();
      expect(text()).not.toContain('Ya tenés este libro');

      button('Buscar')!.click();
      http.expectOne(`${api}/isbn/9780306406157`).flush(ok({ ...found, isbn13: '9780306406157', existingBookId: 9 }));
      fixture.detectChanges();
      expect(text()).toContain('Ya tenés este libro');
    });

    it('asks for an ISBN when the field is empty', () => {
      type('isbn', '');

      button('Buscar')!.click();
      fixture.detectChanges();

      expect(text()).toContain('Escribí un ISBN para buscar');
    });

    it('disables the button without a connection and says why', () => {
      online.set(false);
      fixture.detectChanges();

      expect(button('Buscar')!.disabled).toBeTrue();
      expect(text()).toContain('Sin conexión: la búsqueda por ISBN necesita internet.');
      expect(field('isbn').getAttribute('aria-describedby')).toBe('isbn-offline');
    });

    it('stops tying the book to the uploaded file when the cover of the search replaces it', () => {
      button('Buscar')!.click();
      http.expectOne(`${api}/isbn/9780306406157`).flush(ok({ ...found, isbn13: '9780306406157' }));
      fixture.detectChanges();
      expect(text()).toContain('Ahora: Una imagen subida');

      (q<HTMLButtonElement>('button[aria-label="Reemplazar portada"]'))!.click();
      fixture.detectChanges();
      button('Guardar cambios')!.click();

      const request = http.expectOne(`${api}/books/5`);
      expect(request.request.method).toBe('PUT');
      expect(request.request.body.imageUrl).toBe('https://covers.test/b/id/1-L.jpg');
      expect(request.request.body.imagePath).toBeNull();
      request.flush(ok(stored));
    });
  });
});
