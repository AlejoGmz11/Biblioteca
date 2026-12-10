import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { NextRead, Saga } from '../../core/models';
import { ContinueSagasComponent } from './continue-sagas.component';

function saga(id: number, name: string, over: Partial<Saga> = {}): Saga {
  return { id, name, bookCount: 3, ownedCount: 3, finishedCount: 1, readingCount: 0, covers: [], ...over };
}

const next = (kind: NextRead['kind'], title = 'Libro'): NextRead => ({ kind, bookId: 1, title, missingOrder: 2 });

describe('ContinueSagasComponent', () => {
  let fixture: ComponentFixture<ContinueSagasComponent>;
  const text = () => (fixture.nativeElement.textContent as string).replace(/\s+/g, ' ');
  const names = () =>
    Array.from(fixture.nativeElement.querySelectorAll('li p.font-serif')).map((p) => (p as HTMLElement).textContent!.trim());

  function show(sagas: Saga[]): void {
    fixture.componentRef.setInput('sagas', sagas);
    fixture.detectChanges();
  }

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [ContinueSagasComponent],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])]
    }).compileComponents();
    fixture = TestBed.createComponent(ContinueSagasComponent);
  });

  it('shows only the sagas that were started and are not finished', () => {
    show([
      saga(1, 'Sin empezar', { finishedCount: 0, nextBook: next('NEXT') }),
      saga(2, 'En curso', { nextBook: next('NEXT', 'Mesías') }),
      saga(3, 'Completa', { finishedCount: 3, nextBook: null }),
      saga(4, 'Leyendo', { finishedCount: 0, readingCount: 1, nextBook: next('CONTINUE', 'Dune') })
    ]);

    expect(names()).toEqual(['Leyendo', 'En curso']);
    expect(text()).toContain('Seguí tus sagas');
    expect(text()).toContain('Seguís con «Dune»');
    expect(text()).toContain('Sigue «Mesías»');
  });

  it('puts the books being read first and the ones with a missing number last', () => {
    show([
      saga(1, 'A', { nextBook: next('MISSING') }),
      saga(2, 'B', { nextBook: next('NEXT') }),
      saga(3, 'C', { nextBook: next('CONTINUE') })
    ]);

    expect(names()).toEqual(['C', 'B', 'A']);
  });

  it('keeps the order of the list among equals and shows three at most', () => {
    show(['A', 'B', 'C', 'D', 'E'].map((name, i) => saga(i + 1, name, { nextBook: next('NEXT') })));

    expect(names()).toEqual(['A', 'B', 'C']);
  });

  it('links to each saga and to the whole list', () => {
    show([saga(7, 'Dune', { nextBook: next('NEXT') })]);

    expect(fixture.nativeElement.querySelector('a[href="/sagas/7"]')).not.toBeNull();
    expect(fixture.nativeElement.querySelector('a[href="/sagas"]')).not.toBeNull();
  });

  it('shows nothing when no saga is in progress', () => {
    show([saga(1, 'Completa', { nextBook: null, finishedCount: 3 })]);

    expect(text()).not.toContain('Seguí tus sagas');
  });
});
