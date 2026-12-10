import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Router, provideRouter } from '@angular/router';
import { environment } from '../../../environments/environment';
import { SagaBook, SagaDetail } from '../../core/models';
import { SagaDetailPage } from './saga-detail.page';

const url = `${environment.apiUrl}/sagas`;
const ok = (data: unknown) => ({ success: true, message: 'OK', data, timestamp: '' });

function book(id: number, title: string, over: Partial<SagaBook> = {}): SagaBook {
  return { id, title, author: 'Herbert', order: id, status: 'PENDING', timesRead: 0, ...over };
}

function detail(over: Partial<SagaDetail> = {}): SagaDetail {
  return {
    id: 5, name: 'Dune', bookCount: 3, ownedCount: 3, totalBooks: null, finishedCount: 1, readingCount: 0,
    covers: [], nextBook: { kind: 'NEXT', bookId: 2, title: 'Mesías', order: 2 },
    books: [book(1, 'Dune', { status: 'FINISHED', timesRead: 1, rating: 4 }), book(2, 'Mesías'), book(3, 'Hijos')],
    ...over
  };
}

describe('SagaDetailPage', () => {
  let fixture: ComponentFixture<SagaDetailPage>;
  let http: HttpTestingController;

  const root = () => fixture.nativeElement as HTMLElement;
  const text = () => (root().textContent ?? '').replace(/\s+/g, ' ');
  const button = (label: string, scope: ParentNode = root()) =>
    Array.from(scope.querySelectorAll('button')).find((b) => b.textContent?.trim() === label)!;
  const labelled = (label: string) => root().querySelector(`[aria-label="${label}"]`) as HTMLButtonElement;
  const titles = () =>
    Array.from(root().querySelectorAll('ol li a')).map((a) => a.textContent?.trim());

  function type(selector: string, value: string): void {
    const input = root().querySelector(selector) as HTMLInputElement;
    input.value = value;
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
  }

  function openMenu(item: string): void {
    labelled('Más acciones').click();
    fixture.detectChanges();
    button(item, root().querySelector('#saga-menu')!).click();
    fixture.detectChanges();
  }

  /** Responde el diálogo abierto. */
  function confirmDialog(label: string): void {
    fixture.detectChanges();
    button(label, root().querySelector('[role="alertdialog"]')!).click();
    fixture.detectChanges();
  }

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [SagaDetailPage],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])]
    }).compileComponents();
    fixture = TestBed.createComponent(SagaDetailPage);
    http = TestBed.inject(HttpTestingController);
    fixture.componentRef.setInput('id', '5');
    fixture.detectChanges();
  });

  afterEach(() => http.verify());

  function load(saga: SagaDetail = detail()): void {
    http.expectOne(`${url}/5`).flush(ok(saga));
    fixture.detectChanges();
  }

  it('shows the progress, what comes next and the books in order with their state', () => {
    load();

    expect(text()).toContain('1 de 3 leídos');
    expect(text()).toContain('Sigue «Mesías»');
    expect(titles()).toEqual(['Dune', 'Mesías', 'Hijos']);
    expect(text()).toContain('Leído');
    expect(text()).toContain('Pendiente');
    expect(root().querySelector('a[href="/books/2"]')).not.toBeNull();
  });

  it('warns about a missing number instead of pointing at a book', () => {
    load(detail({ nextBook: { kind: 'MISSING', missingOrder: 2 } }));

    expect(text()).toContain('Te falta el n.º 2');
    expect(root().querySelector('#next-title')?.parentElement?.querySelector('a')).toBeNull();
  });

  it('says so when the saga is complete', () => {
    load(detail({ nextBook: null, finishedCount: 3 }));

    expect(text()).toContain('Saga completa');
  });

  it('shows rereads and the unnumbered books last', () => {
    load(detail({
      books: [
        book(1, 'Dune', { status: 'READING', timesRead: 1 }),
        book(2, 'Mesías', { status: 'FINISHED', timesRead: 2 }),
        book(3, 'Extra', { order: null })
      ]
    }));

    expect(text()).toContain('Releyendo');
    expect(text()).toContain('Leído 2 veces');
    expect(root().querySelectorAll('ol li')[2].textContent).toContain('–');
  });

  it('says so when the saga does not exist', () => {
    http.expectOne(`${url}/5`).flush(null, { status: 404, statusText: 'Not Found' });
    fixture.detectChanges();

    expect(text()).toContain('No encontramos esta saga');
  });

  describe('edition', () => {
    beforeEach(async () => {
      load();
      button('Editar')!.click();
      fixture.detectChanges();
      // Los campos de un formulario se conectan en una microtarea: hasta entonces ignoran lo que se escribe
      await fixture.whenStable();
    });

    it('saves the name and the total', () => {
      type('#saga-name', ' Crónicas de Dune ');
      type('#saga-total', '6');
      root().querySelector('form')!.dispatchEvent(new Event('submit'));

      const request = http.expectOne(`${url}/5`);
      expect(request.request.method).toBe('PUT');
      expect(request.request.body).toEqual({ name: 'Crónicas de Dune', totalBooks: 6 });
      request.flush(ok(detail({ name: 'Crónicas de Dune', totalBooks: 6 })));
      fixture.detectChanges();

      expect(root().querySelector('form')).toBeNull();
      expect(root().querySelector('h1')?.textContent).toContain('Crónicas de Dune');
      expect(text()).toContain('1 de 6 leídos');
    });

    it('sends no total when the field is empty', () => {
      root().querySelector('form')!.dispatchEvent(new Event('submit'));

      expect(http.expectOne(`${url}/5`).request.body).toEqual({ name: 'Dune', totalBooks: null });
    });

    it('shows what the server says when the name is taken', () => {
      type('#saga-name', 'Fundación');
      root().querySelector('form')!.dispatchEvent(new Event('submit'));
      http.expectOne(`${url}/5`).flush(
        { success: false, message: 'Ya tenés una saga llamada «Fundación»' },
        { status: 409, statusText: 'Conflict' }
      );
      fixture.detectChanges();

      expect(root().querySelector('form [role="alert"]')?.textContent).toContain('Ya tenés una saga llamada');
      expect(root().querySelector('form')).not.toBeNull();
    });

    it('does not send an empty name', () => {
      type('#saga-name', '   ');
      root().querySelector('form')!.dispatchEvent(new Event('submit'));
      fixture.detectChanges();

      http.expectNone(`${url}/5`);
      expect(text()).toContain('El nombre es obligatorio');
    });

    it('can be cancelled', () => {
      button('Cancelar')!.click();
      fixture.detectChanges();

      expect(root().querySelector('form')).toBeNull();
    });
  });

  describe('order', () => {
    beforeEach(() => {
      load();
      openMenu('Reordenar los libros');
    });

    it('moves the books and saves the new order', () => {
      labelled('Bajar «Dune»').click();
      fixture.detectChanges();
      expect(titles()).toEqual(['Mesías', 'Dune', 'Hijos']);

      labelled('Subir «Hijos»').click();
      fixture.detectChanges();
      button('Guardar orden')!.click();

      const request = http.expectOne(`${url}/5/order`);
      expect(request.request.method).toBe('PUT');
      expect(request.request.body).toEqual({ bookIds: [2, 3, 1] });
      request.flush(ok(detail({ books: [book(2, 'Mesías', { order: 1 }), book(3, 'Hijos', { order: 2 }), book(1, 'Dune', { order: 3 })] })));
      fixture.detectChanges();

      expect(root().querySelector('[aria-label="Subir «Hijos»"]')).toBeNull();
      expect(titles()).toEqual(['Mesías', 'Hijos', 'Dune']);
    });

    it('cannot save until something moves, and cancelling restores the order', () => {
      expect(button('Guardar orden')!.disabled).toBeTrue();
      expect(labelled('Subir «Dune»').disabled).toBeTrue();
      expect(labelled('Bajar «Hijos»').disabled).toBeTrue();

      labelled('Bajar «Dune»').click();
      fixture.detectChanges();
      button('Cancelar')!.click();
      fixture.detectChanges();

      expect(titles()).toEqual(['Dune', 'Mesías', 'Hijos']);
      http.expectNone(`${url}/5/order`);
    });
  });

  describe('merge', () => {
    beforeEach(() => {
      load();
      openMenu('Unir otra saga a esta');
      http.expectOne(url).flush(ok([
        { id: 5, name: 'Dune', bookCount: 3, ownedCount: 3, finishedCount: 1, readingCount: 0, covers: [] },
        { id: 6, name: 'dune', bookCount: 2, ownedCount: 2, finishedCount: 0, readingCount: 0, covers: [] }
      ]));
      fixture.detectChanges();
    });

    it('offers the other sagas only and asks before merging', () => {
      const options = Array.from(root().querySelectorAll('#merge-with option')).map((o) => o.textContent?.trim());
      expect(options).toEqual(['Elegí una…', 'dune (2)']);
      expect(button('Unir')!.disabled).toBeTrue();

      const select = root().querySelector('#merge-with') as HTMLSelectElement;
      select.value = select.options[1].value;
      select.dispatchEvent(new Event('change'));
      fixture.detectChanges();
      button('Unir')!.click();
      fixture.detectChanges();

      expect(root().querySelector('[role="alertdialog"]')?.textContent).toContain('Los libros de «dune» pasan a «Dune»');
      confirmDialog('Unir');
      const request = http.expectOne(`${url}/5/merge`);
      expect(request.request.method).toBe('POST');
      expect(request.request.body).toEqual({ sagaId: 6 });
      request.flush(ok(detail({ bookCount: 5, ownedCount: 5 })));
      fixture.detectChanges();

      expect(root().querySelector('#merge-with')).toBeNull();
      expect(text()).toContain('1 de 5 leídos');
    });
  });

  describe('delete', () => {
    it('explains what happens to the books and goes back to the list', () => {
      load();
      const navigate = spyOn(TestBed.inject(Router), 'navigate').and.resolveTo(true);
      openMenu('Eliminar saga');

      expect(root().querySelector('[role="alertdialog"]')?.textContent)
        .toContain('Los 3 libros de «Dune» pasan a ser autoconclusivos');
      confirmDialog('Eliminar saga');

      const request = http.expectOne(`${url}/5`);
      expect(request.request.method).toBe('DELETE');
      request.flush(ok(null));

      expect(navigate).toHaveBeenCalledOnceWith(['/sagas']);
    });
  });
});
