import { fixPageTurns, PagedManager } from './page-turns';

describe('fixPageTurns', () => {
  const DELTA = 485;
  let calls: string[];
  let manager: PagedManager;
  let relocate: jasmine.Spy;

  /** Un capítulo de `pages` páginas, parado en `scrollLeft`. */
  function open(scrollLeft: number, pages = 3, direction = 'ltr'): void {
    calls = [];
    relocate = jasmine.createSpy('relocate');
    manager = {
      container: { scrollLeft, scrollWidth: pages * DELTA },
      layout: { delta: DELTA },
      settings: { direction },
      next: () => calls.push('next'),
      prev: () => calls.push('prev'),
      display: () => calls.push('display'),
      counter: () => calls.push('counter'),
      paginatedLocation: () => [{ pages: [1] }],
      scrollTo: (x) => {
        manager.container.scrollLeft = x;
        calls.push(`scrollTo ${x}`);
      }
    };
    fixPageTurns(manager, relocate);
  }

  it('muestra la última página aunque el desplazamiento se haya pasado unos píxeles', () => {
    open(DELTA + 4.33);
    manager.next();
    expect(calls).toEqual([`scrollTo ${2 * DELTA}`]);
  });

  it('en la última página pasa al capítulo siguiente', () => {
    open(2 * DELTA - 0.33);
    manager.next();
    expect(calls).toEqual(['next']);
  });

  it('en la primera página vuelve al capítulo anterior aunque quede un resto', () => {
    open(0.33);
    manager.prev();
    expect(calls).toEqual(['prev']);
    expect(manager.container.scrollLeft).toBe(0);
  });

  it('dentro del capítulo retrocede una página exacta', () => {
    open(2 * DELTA + 1);
    manager.prev();
    expect(calls).toEqual([`scrollTo ${DELTA}`]);
  });

  it('cuenta la página que se ve y no la anterior', () => {
    open(DELTA - 0.001);
    expect(manager.paginatedLocation()[0].pages).toEqual([2]);
  });

  it('al volver a un capítulo que se encoge, sigue en su última página', () => {
    open(0, 16);
    manager.prev();
    manager.container.scrollWidth = 11 * DELTA;
    manager.counter({ widthDelta: -5 * DELTA });
    expect(manager.container.scrollLeft).toBe(10 * DELTA);
    expect(relocate).toHaveBeenCalled();
  });

  it('después de pasar de página, un cambio de ancho ya no mueve la lectura', () => {
    open(0, 16);
    manager.prev();
    manager.next();
    const before = manager.container.scrollLeft;
    manager.counter({ widthDelta: -5 * DELTA });
    expect(manager.container.scrollLeft).toBe(before);
    expect(relocate).not.toHaveBeenCalled();
  });

  it('deja como está un libro de derecha a izquierda', () => {
    open(DELTA, 3, 'rtl');
    manager.next();
    manager.prev();
    manager.counter({});
    expect(calls).toEqual(['next', 'prev', 'counter']);
    expect(manager.paginatedLocation()[0].pages).toEqual([1]);
  });
});
