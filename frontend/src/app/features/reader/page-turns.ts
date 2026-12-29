/** Lo que se usa del paginador de epub.js (manager `default`), que no está en sus tipos. */
export interface PagedManager {
  container: { scrollLeft: number; scrollWidth: number };
  layout: { delta: number; name?: string };
  settings: { direction?: string };
  next(): unknown;
  prev(): unknown;
  display(...args: unknown[]): unknown;
  counter(bounds: unknown): void;
  paginatedLocation(): { pages: number[] }[];
  scrollTo(x: number, y: number, silent: boolean): void;
}

/**
 * Corrige tres fallos de epub.js 0.3.93 al pasar de página:
 *
 * - Con la pantalla ampliada el desplazamiento queda en fracciones de píxel, que se acumulan
 *   página a página. `next` las compara sin margen y saltaba de capítulo sin mostrar la última.
 * - El número de página se redondeaba hacia abajo y contaba una menos.
 * - Al volver al capítulo anterior, si este se acomodaba después de abrirse (letra, imágenes),
 *   se descontaba dos veces la diferencia y quedaba por la mitad en vez de en su final.
 *
 * Los libros de derecha a izquierda y los de maquetación fija siguen como los trata epub.js.
 */
export function fixPageTurns(manager: PagedManager, relocate: () => void): void {
  const handled = () => manager.settings.direction !== 'rtl' && manager.layout.name !== 'pre-paginated';
  const page = () => Math.round(manager.container.scrollLeft / manager.layout.delta);
  const pages = () => Math.round(manager.container.scrollWidth / manager.layout.delta);
  // Siempre a un múltiplo exacto de la página: sumando de a una se arrastra el redondeo
  const show = (index: number) => manager.scrollTo(index * manager.layout.delta, 0, true);
  /** Se entró al capítulo desde el siguiente: hay que seguir en su final aunque cambie de ancho. */
  let landingAtEnd = false;

  const next = manager.next.bind(manager);
  manager.next = () => {
    landingAtEnd = false;
    return handled() && page() + 1 < pages() ? show(page() + 1) : next();
  };

  const prev = manager.prev.bind(manager);
  manager.prev = () => {
    landingAtEnd = false;
    if (!handled()) return prev();
    if (page() > 0) return show(page() - 1);
    // Un resto de menos de un píxel no es otra página
    manager.container.scrollLeft = 0;
    landingAtEnd = true;
    return prev();
  };

  const display = manager.display.bind(manager);
  manager.display = (...args) => {
    landingAtEnd = false;
    return display(...args);
  };

  const counter = manager.counter.bind(manager);
  manager.counter = (bounds) => {
    if (!handled()) {
      counter(bounds);
    } else if (landingAtEnd) {
      show(pages() - 1);
      relocate();
    }
  };

  const locate = manager.paginatedLocation.bind(manager);
  manager.paginatedLocation = () => {
    const sections = locate();
    if (handled() && sections.length === 1) sections[0].pages = [page() + 1];
    return sections;
  };
}
