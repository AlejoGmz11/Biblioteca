import { ComponentFixture, TestBed } from '@angular/core/testing';
import { BookSearcher, SearchHandlers, SearchHit, SearchRun } from './book-search';
import { ReaderSearchComponent } from './reader-search.component';

/** Un visor de mentira: guarda cada búsqueda para responderla cuando el test quiera. */
class FakeSearcher implements BookSearcher {
  runs: { query: string; handlers: SearchHandlers; cancelled: boolean }[] = [];

  search(query: string, handlers: SearchHandlers): SearchRun {
    const run = { query, handlers, cancelled: false };
    this.runs.push(run);
    return { cancel: () => (run.cancelled = true) };
  }

  open = jasmine.createSpy('open').and.resolveTo(true);
  point = jasmine.createSpy('point').and.returnValue(null);
  returnTo = jasmine.createSpy('returnTo').and.resolveTo();
}

const hit = (id: number, over: Partial<SearchHit> = {}): SearchHit => ({
  id, label: 'Capítulo 1', before: 'Una ', match: 'canción', after: ' suave.', target: `epubcfi(/6/${id})`, ...over
});

describe('ReaderSearchComponent', () => {
  let fixture: ComponentFixture<ReaderSearchComponent>;
  let searcher: FakeSearcher;
  const text = () => (fixture.nativeElement.textContent as string).replace(/\s+/g, ' ');
  const input = () => fixture.nativeElement.querySelector('input[type="search"]') as HTMLInputElement;
  const button = (label: string) =>
    (Array.from(fixture.nativeElement.querySelectorAll('button')) as HTMLButtonElement[]).find(
      (b) => b.textContent?.trim() === label
    );
  const last = () => searcher.runs[searcher.runs.length - 1];

  function search(query: string): void {
    input().value = query;
    input().dispatchEvent(new Event('input'));
    fixture.nativeElement.querySelector('form').dispatchEvent(new Event('submit'));
    fixture.detectChanges();
  }

  beforeEach(async () => {
    await TestBed.configureTestingModule({ imports: [ReaderSearchComponent] }).compileComponents();
    fixture = TestBed.createComponent(ReaderSearchComponent);
    searcher = new FakeSearcher();
    fixture.componentRef.setInput('searcher', searcher);
    fixture.detectChanges();
  });

  it('explains how it compares before anything is searched', () => {
    expect(text()).toContain('No distingue tildes ni mayúsculas');
    expect(text()).toContain('«año» no es «ano»');
  });

  it('asks for at least two letters without searching', () => {
    search('a');

    expect(text()).toContain('Escribe al menos 2 letras');
    expect(searcher.runs).toHaveSize(0);

    search('  ');
    expect(searcher.runs).toHaveSize(0);
  });

  it('hands the query to the viewer and shows the progress and the hits as they arrive', () => {
    search('Canción');
    expect(searcher.runs.map((run) => run.query)).toEqual(['Canción']);
    expect(text()).toContain('Buscando… 0 de …');

    last().handlers.onProgress(2, 30);
    last().handlers.onHits([hit(1), hit(2, { label: 'Capítulo 2', before: 'La ', match: 'CANCION', after: ' del año' })]);
    fixture.detectChanges();

    expect(text()).toContain('Buscando… 2 de 30 secciones · 2 resultados');
    const marks = Array.from(fixture.nativeElement.querySelectorAll('mark')).map((m) => (m as HTMLElement).textContent);
    expect(marks).toEqual(['canción', 'CANCION']);
    expect(text()).toContain('Capítulo 2');
    expect(button('Cancelar')).toBeDefined();
    expect(button('Buscar')!.disabled).toBeTrue();
  });

  it('counts pages instead of sections for a PDF', () => {
    fixture.componentRef.setInput('unit', 'páginas');
    search('canción');

    last().handlers.onProgress(120, 900);
    fixture.detectChanges();

    expect(text()).toContain('Buscando… 120 de 900 páginas');
  });

  it('says how many it found when it is done', () => {
    search('canción');
    last().handlers.onHits([hit(1)]);
    last().handlers.onDone({ truncated: false, noText: false });
    fixture.detectChanges();

    expect(text()).toContain('1 resultado');
    expect(button('Cancelar')).toBeUndefined();
    expect(button('Buscar')!.disabled).toBeFalse();
  });

  it('says so when the book has no such text', () => {
    search('  palabraqueno ');
    last().handlers.onDone({ truncated: false, noText: false });
    fixture.detectChanges();

    expect(text()).toContain('No encontramos «palabraqueno»');
  });

  it('says so when the cap was reached', () => {
    search('canción');
    last().handlers.onHits([hit(1)]);
    last().handlers.onDone({ truncated: true, noText: false });
    fixture.detectChanges();

    expect(text()).toContain('Se muestran los primeros 200 resultados');
  });

  it('says so when there is no text at all, with the reason when it is known', () => {
    fixture.componentRef.setInput('noTextHint', 'parece un PDF escaneado');
    search('canción');
    last().handlers.onDone({ truncated: false, noText: true });
    fixture.detectChanges();

    expect(text()).toContain('Este libro no tiene texto que buscar (parece un PDF escaneado)');
  });

  it('reports a book that could not be searched', () => {
    search('canción');
    last().handlers.onDone({ truncated: false, noText: false, failed: true });
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('[role="alert"]')?.textContent).toContain('No se pudo recorrer el libro');
  });

  it('can be cancelled, and what arrives late is ignored', () => {
    search('canción');
    const run = last();

    button('Cancelar')!.click();
    run.handlers.onHits([hit(1)]);
    run.handlers.onDone({ truncated: false, noText: false });
    fixture.detectChanges();

    expect(run.cancelled).toBeTrue();
    expect(text()).toContain('Búsqueda cancelada · 0 resultados');
    expect(fixture.nativeElement.querySelectorAll('mark')).toHaveSize(0);
  });

  it('cancels the previous search when a new one starts and ignores its answers', () => {
    search('canción');
    const first = last();
    first.handlers.onHits([hit(1)]);

    search('biblioteca');
    first.handlers.onHits([hit(2)]);
    first.handlers.onDone({ truncated: false, noText: false });
    last().handlers.onHits([hit(1, { match: 'biblioteca' })]);
    fixture.detectChanges();

    expect(first.cancelled).toBeTrue();
    const marks = Array.from(fixture.nativeElement.querySelectorAll('mark')).map((m) => (m as HTMLElement).textContent);
    expect(marks).toEqual(['biblioteca']);
  });

  it('tells which hit was chosen and marks it', () => {
    const chosen: SearchHit[] = [];
    fixture.componentInstance.hitSelected.subscribe((value) => chosen.push(value));
    search('canción');
    last().handlers.onHits([hit(1), hit(2)]);
    fixture.detectChanges();

    (fixture.nativeElement.querySelectorAll('ol button')[1] as HTMLButtonElement).click();
    fixture.detectChanges();

    expect(chosen.map((value) => value.id)).toEqual([2]);
    const items = fixture.nativeElement.querySelectorAll('ol button');
    expect(items[0].getAttribute('aria-current')).toBeNull();
    expect(items[1].getAttribute('aria-current')).toBe('true');
  });

  it('forgets the results when the book (or the viewer) changes', () => {
    search('canción');
    last().handlers.onHits([hit(1)]);
    fixture.detectChanges();

    fixture.componentRef.setInput('searcher', new FakeSearcher());
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelectorAll('mark')).toHaveSize(0);
    expect(text()).toContain('No distingue tildes');
  });

  it('asks the panel to close with Escape in the box', () => {
    let escaped = 0;
    fixture.componentInstance.escape.subscribe(() => escaped++);

    input().dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));

    expect(escaped).toBe(1);
  });

  it('puts the cursor in the box on request', () => {
    document.body.appendChild(fixture.nativeElement);

    fixture.componentInstance.focus();

    expect(document.activeElement).toBe(input());
    fixture.nativeElement.remove();
  });

  it('does not search without a viewer', () => {
    fixture.componentRef.setInput('searcher', null);
    fixture.detectChanges();

    expect(button('Buscar')!.disabled).toBeTrue();
  });

  it('stops the search when it is destroyed', () => {
    search('canción');
    const run = last();

    fixture.destroy();

    expect(run.cancelled).toBeTrue();
  });
});
