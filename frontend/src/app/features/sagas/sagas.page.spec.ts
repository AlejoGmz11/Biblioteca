import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { environment } from '../../../environments/environment';
import { Saga } from '../../core/models';
import { SagasPage } from './sagas.page';

const url = `${environment.apiUrl}/sagas`;
const ok = (data: unknown) => ({ success: true, message: 'OK', data, timestamp: '' });

function saga(over: Partial<Saga>): Saga {
  return { id: 1, name: 'Dune', bookCount: 2, ownedCount: 2, finishedCount: 0, readingCount: 0, covers: [], ...over };
}

describe('SagasPage', () => {
  let fixture: ComponentFixture<SagasPage>;
  let http: HttpTestingController;
  const text = () => (fixture.nativeElement.textContent as string).replace(/\s+/g, ' ');

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [SagasPage],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])]
    }).compileComponents();
    fixture = TestBed.createComponent(SagasPage);
    http = TestBed.inject(HttpTestingController);
    fixture.detectChanges();
  });

  afterEach(() => http.verify());

  it('shows every saga with its progress and what comes next', () => {
    http.expectOne(url).flush(
      ok([
        saga({
          id: 1, name: 'Dune', totalBooks: 3, finishedCount: 1,
          nextBook: { kind: 'MISSING', missingOrder: 2 }
        }),
        saga({
          id: 2, name: 'Fundación', readingCount: 1,
          covers: [{ bookId: 7, imageUrl: 'https://example.test/f.jpg' }],
          nextBook: { kind: 'CONTINUE', bookId: 7, title: 'Fundación e Imperio' }
        })
      ])
    );
    fixture.detectChanges();

    expect(text()).toContain('Trilogía');
    expect(text()).toContain('1 de 3 leídos');
    expect(text()).toContain('Te falta el n.º 2');
    expect(text()).toContain('Bilogía');
    expect(text()).toContain('Seguís con «Fundación e Imperio»');
    const links = Array.from(fixture.nativeElement.querySelectorAll('a[href^="/sagas/"]')) as HTMLAnchorElement[];
    expect(links.map((a) => a.getAttribute('href'))).toEqual(['/sagas/1', '/sagas/2']);
    expect(fixture.nativeElement.querySelector('img')?.getAttribute('src')).toBe('https://example.test/f.jpg');
  });

  it('shows the progress as an accessible bar', () => {
    http.expectOne(url).flush(ok([saga({ finishedCount: 1, ownedCount: 4, bookCount: 4 })]));
    fixture.detectChanges();

    const bar = fixture.nativeElement.querySelector('[role="progressbar"]') as HTMLElement;
    expect(bar.getAttribute('aria-valuenow')).toBe('25');
    expect(bar.getAttribute('aria-label')).toBe('Progreso de Dune');
  });

  it('explains how to get sagas when there are none', () => {
    http.expectOne(url).flush(ok([]));
    fixture.detectChanges();

    expect(text()).toContain('Todavía no tenés sagas');
    expect(fixture.nativeElement.querySelector('a[href="/books/new"]')).not.toBeNull();
  });

  it('can retry after a failure', () => {
    http.expectOne(url).flush('boom', { status: 500, statusText: 'Server Error' });
    fixture.detectChanges();
    expect(text()).toContain('No se pudieron cargar las sagas');

    (fixture.nativeElement.querySelector('[role="alert"] button') as HTMLButtonElement).click();
    http.expectOne(url).flush(ok([saga({})]));
    fixture.detectChanges();

    expect(text()).toContain('Dune');
    expect(text()).not.toContain('No se pudieron cargar');
  });
});
