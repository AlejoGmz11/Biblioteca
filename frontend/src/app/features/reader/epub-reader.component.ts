import {
  ChangeDetectionStrategy,
  computed,
  Component,
  DestroyRef,
  ElementRef,
  NgZone,
  afterNextRender,
  effect,
  inject,
  input,
  output,
  signal,
  viewChild
} from '@angular/core';
import type Book from 'epubjs/types/book';
import type Rendition from 'epubjs/types/rendition';
import type { NavItem } from 'epubjs/types/navigation';
import type Section from 'epubjs/types/section';
import { normalizeQuery } from '../../core/utils/search-text';
import { BookSearcher, MAX_HITS, ReaderPoint, SearchHandlers, SearchHit, SearchRun } from './book-search';
import { SearchableSection, searchSections } from './epub-search';
import { extractWord } from './reader-words';
import { TapZone, tapZone } from './tap-zone';
import { ViewportService } from '../../core/services/viewport.service';
import type { Span } from './reading-tracker';

export interface EpubTocItem {
  label: string;
  href: string;
  level: number;
}

/** Progreso de lectura al estilo Apple Books. Los nulos significan "aún no se sabe". */
export interface ReadingProgress {
  /** Página actual y total del libro con el tamaño de letra y de ventana actuales (total estimado). */
  page: number | null;
  totalPages: number | null;
  /** 0–100. */
  percentage: number | null;
  /** Pantalla actual y total dentro del capítulo (con la maquetación actual). */
  chapterPage: number | null;
  chapterTotal: number | null;
  /** Lo que se ve, de 0 a 1 sobre el libro; falta mientras no haya localizaciones. */
  span?: Span | null;
  /** Se ve el final del libro. */
  atEnd?: boolean;
  /** Páginas del libro según su cantidad de texto, para contar lo leído si no se saben. */
  estimatedPages?: number | null;
}

/** Cada cuántos caracteres se marca una localización; sirven para medir cuánto texto tiene cada sección. */
const CHARS_PER_LOCATION = 1000;

/** Texto de una página impresa normal. */
const CHARS_PER_PAGE = 1800;

const LOCATIONS_PREFIX = 'mylibrary-epub-locations-';

/** Clave de las localizaciones guardadas. El tamaño distingue un archivo reemplazado. */
export function locationsCacheKey(bookKey: string, fileSize: number): string {
  return `${LOCATIONS_PREFIX}${bookKey}-${fileSize}`;
}

/** Borra las localizaciones de versiones anteriores del archivo de un libro. */
export function dropStaleLocations(storage: Storage, bookKey: string, current: string): void {
  const unversioned = `${LOCATIONS_PREFIX}${bookKey}`;
  const keys = Array.from({ length: storage.length }, (_, i) => storage.key(i)!);
  for (const key of keys) {
    if (key !== current && (key === unversioned || key.startsWith(`${unversioned}-`))) {
      storage.removeItem(key);
    }
  }
}

/** Papel y tinta del libro. Claro: crema (#fefae0) con el oliva oscuro del resto de la app. */
const PAPER = {
  light: { paper: '#fefae0', text: '#2e3221', link: '#8a5a2b', selection: '#d4a373', selectionText: '#2e3221' },
  dark: { paper: '#1d2318', text: '#e6e2d6', link: '#c9a97f', selection: '#936639', selectionText: '#fefae0' }
} as const;

/** Espera tras el último cambio de tamaño del visor antes de volver a maquetar. */
// La selección de una palabra se reparte entre los visores: vive en reader-words.ts
export { extractWord };

const RESIZE_DEBOUNCE_MS = 150;

/** Margen para que el libro termine de maquetarse antes de recolocar un ancla o un CFI. */
const LAYOUT_SETTLE_MS = 150;

/** Cuánto queda marcado un resultado de la búsqueda al llegar a él. */
const HIT_MARK_MS = 3500;

/** Forma del evento `relocated` de epub.js (solo lo que usamos). */
interface EpubLocation {
  start: { cfi: string; href: string; index: number; displayed?: { page: number; total: number } };
  end?: { cfi: string };
  atEnd?: boolean;
}

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/** Resuelve `href` contra la ruta del documento que lo contiene (p. ej. `Text/nav.xhtml`). */
function resolveAgainst(basePath: string, href: string): string {
  return safeDecode(new URL(href, `http://epub.invalid/${basePath}`).pathname.slice(1));
}

/**
 * Lector EPUB sobre epub.js: paginado, con tema claro/oscuro sincronizado con
 * la app, tamaño de fuente ajustable y ubicación (CFI) para reanudar.
 */
/** Desde cuántos caracteres una sección se considera de texto y no una portada o lámina. */
const TEXT_PAGE_CHARS = 200;

/** Por debajo de este ancho de visor la hoja es de teléfono: letra, títulos y láminas más chicos. */
const COMPACT_WIDTH = 480;
const COMPACT_FONT = 0.94;

@Component({
  selector: 'app-epub-reader',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block h-full w-full' },
  template: `
    @if (error()) {
      <p class="p-6 text-center text-sm text-red-600 dark:text-red-400" role="alert">{{ error() }}</p>
    } @else if (!ready()) {
      <p class="p-6 text-center text-sm text-slate-500" role="status">Preparando el libro…</p>
    }
    <!-- Márgenes de página: epub.js mide este contenedor para paginar el texto -->
    <div class="relative h-full w-full px-1 py-2 sm:px-10 sm:py-8" (click)="onMarginClick($event)">
      <div
        #viewer
        class="h-full w-full"
        [class.invisible]="!ready()"
        (touchstart)="onTouchStart($event)"
        (touchend)="onTouchEnd($event)"
      ></div>
      <!-- Safari no entrega los toques del marco del libro: en iPhone los bordes los recoge la app -->
      @if (edgeZones()) {
        @for (zone of edges; track zone) {
          <div
            class="absolute inset-y-0 w-[18%]"
            [class.left-0]="zone === 'prev'"
            [class.right-0]="zone === 'next'"
            aria-hidden="true"
            (click)="$event.stopPropagation(); zoneTap.emit(zone)"
            (touchstart)="onTouchStart($event)"
            (touchend)="onTouchEnd($event)"
          ></div>
        }
      }
    </div>
  `
})
export class EpubReaderComponent implements BookSearcher {
  private readonly zone = inject(NgZone);
  private readonly destroyRef = inject(DestroyRef);

  readonly data = input.required<ArrayBuffer>();
  readonly initialLocation = input<string | null>(null);
  readonly dark = input(false);
  /** Tamaño de fuente en porcentaje (100 = el del libro). */
  readonly fontSize = input(100);

  /** CFI al que se llegó leyendo. No se emite al abrir ni al volver a maquetar (otra letra u otro tamaño). */
  readonly locationChange = output<string>();
  readonly chapterChange = output<string | null>();
  readonly tocLoaded = output<EpubTocItem[]>();
  readonly progressChange = output<ReadingProgress>();
  readonly loaded = output<void>();
  /** Toque en la página (no en un enlace ni con texto seleccionado). */
  readonly zoneTap = output<TapZone>();
  /** Palabra suelta seleccionada en el libro (para el diccionario). */
  readonly wordSelected = output<string>();
  /** Ctrl+F dentro del libro: el navegador no puede buscar en el marco, así que lo pide el lector. */
  readonly searchRequested = output<void>();
  /** Escape dentro del libro: el marco se queda con la tecla y no llega a la página. */
  readonly escapePressed = output<void>();
  /** Clave para cachear las localizaciones en localStorage (p. ej. el id del libro). */
  readonly cacheKey = input<string | null>(null);

  protected readonly ready = signal(false);
  protected readonly error = signal<string | null>(null);

  private readonly viewport = inject(ViewportService);
  private readonly ios = typeof CSS !== 'undefined' && CSS.supports('-webkit-touch-callout', 'none');
  protected readonly edgeZones = computed(() => this.viewport.phone() && this.ios);
  protected readonly edges = ['prev', 'next'] as const;

  private readonly viewer = viewChild.required<ElementRef<HTMLDivElement>>('viewer');

  private book: Book | null = null;
  private rendition: Rendition | null = null;
  private toc: EpubTocItem[] = [];
  /** Posición en el libro de la sección a la que lleva cada entrada del índice (-1 si no se encuentra). */
  private tocSections: number[] = [];
  private destroyed = false;
  /** El resultado de la búsqueda que está marcado en la página, y el temporizador que lo desmarca. */
  private markedCfi: string | null = null;
  private markTimer: ReturnType<typeof setTimeout> | null = null;
  private locationsReady = false;
  private lastLocation: EpubLocation | null = null;
  /**
   * Pasó página, abrió un capítulo o siguió un enlace desde la última maquetación.
   * Recolocar el libro no es avanzar: si se informara, se guardaría como una lectura
   * nueva y podría pisar un avance posterior hecho en otro dispositivo.
   */
  private userMoved = false;
  private touchStartX = 0;
  private resizeObserver: ResizeObserver | null = null;
  private resizeTimer: ReturnType<typeof setTimeout> | null = null;

  // Páginas reales: dependen del tamaño de letra y del tamaño de la ventana.
  /** Caracteres aproximados de cada sección del libro (por posición en el spine). */
  private sectionChars: number[] = [];
  /** Pantallas que ocupa cada sección ya abierta con la maquetación actual. */
  private readonly measuredScreens = new Map<number, number>();
  /** Letra + tamaño del visor con los que se midió `measuredScreens`. */
  private layoutKey = '';
  /** Tamaño de letra ya aplicado al libro, para no recolocar sin motivo. */
  private appliedFontSize: number | null = null;

  constructor() {
    afterNextRender(() => void this.load());

    effect(() => this.applyTheme(this.dark()));
    effect(() => this.applyFontSize(this.fontSize()));

    this.destroyRef.onDestroy(() => {
      this.destroyed = true;
      if (this.markTimer) clearTimeout(this.markTimer);
      this.resizeObserver?.disconnect();
      if (this.resizeTimer) clearTimeout(this.resizeTimer);
      this.rendition?.destroy();
      this.book?.destroy();
    });
  }

  next(): void {
    this.userMoved = true;
    void this.rendition?.next();
  }

  prev(): void {
    this.userMoved = true;
    void this.rendition?.prev();
  }

  /**
   * Claro u oscuro dentro del libro. Se hace con overrides de epub.js (estilos
   * en línea que se reemplazan) y no con un tema registrado por modo: epub.js
   * crea una hoja de estilos por tema y no las reordena, así que la del oscuro,
   * una vez insertada, ganaba siempre a la del claro y el libro se quedaba negro.
   */
  private applyTheme(dark: boolean): void {
    const themes = this.rendition?.themes;
    if (!themes) return;
    const palette = dark ? PAPER.dark : PAPER.light;
    themes.override('color', palette.text, true);
    themes.override('background', palette.paper, true);
    themes.override('--reader-link', palette.link);
    themes.override('--reader-selection', palette.selection);
    themes.override('--reader-selection-text', palette.selectionText);
  }

  /**
   * Reajusta el libro cuando su contenedor cambia de tamaño sin que cambie la
   * ventana (p. ej. al abrir el panel del diccionario); epub.js solo escucha a
   * la ventana. Conserva el punto de lectura.
   */
  private watchViewerSize(): void {
    const viewer = this.viewer().nativeElement;
    const sizeOf = () => `${viewer.clientWidth}x${viewer.clientHeight}`;
    let last = sizeOf();
    this.resizeObserver = new ResizeObserver(() => {
      if (sizeOf() === last) return;
      last = sizeOf();
      if (this.resizeTimer) clearTimeout(this.resizeTimer);
      this.resizeTimer = setTimeout(() => {
        this.rendition?.resize(viewer.clientWidth, viewer.clientHeight);
        // Cambiar el zoom del navegador puede cambiar la escala de la app
        this.applyFontSize(this.fontSize());
      }, RESIZE_DEBOUNCE_MS);
    });
    this.resizeObserver.observe(viewer);
  }

  /**
   * Cambia el tamaño de letra y vuelve a maquetar la sección en el mismo punto
   * de lectura: así no se pierde el sitio y el pie recibe los totales nuevos
   * (con letra más grande el libro tiene más páginas).
   */
  private applyFontSize(size: number): void {
    const rendition = this.rendition;
    // El iframe del libro no hereda la escala de la app: hay que pasársela
    const scale = Number(getComputedStyle(document.documentElement).getPropertyValue('--ui-scale')) || 1;
    const narrow = this.viewer().nativeElement.clientWidth < COMPACT_WIDTH;
    const percent = Math.round(size * scale * (narrow ? COMPACT_FONT : 1));
    if (!rendition || percent === this.appliedFontSize) return;
    const firstTime = this.appliedFontSize === null;
    this.appliedFontSize = percent;
    this.userMoved = false;
    rendition.themes.fontSize(`${percent}%`);
    const cfi = this.lastLocation?.start.cfi;
    if (firstTime || !cfi) return;
    rendition.clear();
    void this.displaySettled(cfi).catch((e) => console.warn('No se pudo recolocar el libro', e));
  }

  /** Abre una entrada del índice. Devuelve `false` si el libro no tiene esa sección. */
  async goTo(href: string): Promise<boolean> {
    const rendition = this.rendition;
    if (!rendition) return false;
    this.userMoved = true;
    const [path, fragment] = href.split('#');
    const section = this.findSection(path);
    try {
      if (section && !fragment) {
        // Sin ancla se abre por posición: epub.js no encuentra por href la primera sección del libro
        await rendition.display(section.index);
      } else {
        await this.displaySettled(href);
      }
      return true;
    } catch (e) {
      console.warn('No se pudo abrir el capítulo', href, e);
      return false;
    }
  }

  /**
   * Abre un punto concreto dentro de una sección (ancla o CFI). epub.js calcula
   * en qué página cae antes de que se aplique la tipografía del tema, así que
   * puede quedarse varias páginas antes: una vez asentada la maquetación se
   * vuelve a colocar en el mismo destino.
   */
  private async displaySettled(target: string): Promise<void> {
    const rendition = this.rendition;
    if (!rendition) return;
    await rendition.display(target);
    await new Promise((resolve) => setTimeout(resolve, LAYOUT_SETTLE_MS));
    if (this.rendition === rendition) {
      await rendition.display(target);
    }
  }

  /**
   * Sección del libro a la que apunta un enlace del índice. Esos enlaces son
   * relativos al documento del índice (p. ej. `Text/nav.xhtml` → `cap001.xhtml`),
   * mientras que epub.js busca las secciones por su ruta relativa al OPF
   * (`Text/cap001.xhtml`): sin esta traducción, el índice no navega.
   */
  private findSection(path: string): Section | null {
    if (!this.book) return null;
    const sections: Section[] = [];
    this.book.spine.each((section: Section) => sections.push(section));

    const navPath = this.book.packaging?.navPath || this.book.packaging?.ncxPath || '';
    const candidates = [resolveAgainst(navPath, path), safeDecode(path)];
    for (const candidate of candidates) {
      const match = sections.find((section) => safeDecode(section.href) === candidate);
      if (match) return match;
    }
    // Último recurso: mismo archivo en otra carpeta
    const fileName = '/' + safeDecode(path).split('/').pop();
    return sections.find((section) => ('/' + safeDecode(section.href)).endsWith(fileName)) ?? null;
  }

  private async load(): Promise<void> {
    try {
      const ePub = (await import('epubjs')).default;
      this.book = ePub(this.data());
      this.rendition = this.book.renderTo(this.viewer().nativeElement, {
        width: '100%',
        height: '100%',
        flow: 'paginated',
        spread: 'none',
        allowScriptedContent: false
      });

      // Paleta tierra de la app dentro del iframe del libro
      // Tipografía de libro (serif, interlineado amplio, texto justificado) y fondo papel
      const typography = {
        'font-family': "Georgia, 'Iowan Old Style', 'Times New Roman', serif",
        'line-height': '1.7',
        'text-align': 'justify',
        hyphens: 'auto'
      };
      // Lo común a los dos modos va en el tema por defecto; los colores se aplican con applyTheme
      this.rendition.themes.default({
        body: typography,
        a: { color: 'var(--reader-link)' },
        // epub.js limita las imágenes al ancho de la columna en píxeles (!important), pero muchos
        // libros dan márgenes laterales a los títulos (p. ej. h1 con margin: 0 10%): la imagen
        // sobresalía de su caja y pasaba a la página siguiente. Esta regla, más específica,
        // la mantiene dentro de su contenedor.
        'body img, body svg': { 'max-width': '100% !important' },
        // En una página con texto, una ilustración grande no puede llevarse la hoja entera.
        // Portadas y láminas (sin texto) se ven completas
        'body.reader-text-page img, body.reader-text-page svg': {
          'max-height': '40vh !important',
          'object-fit': 'contain'
        },
        // En el teléfono el título y la lámina de un capítulo no pueden llevarse media pantalla
        'body.reader-compact.reader-text-page h1, body.reader-compact.reader-text-page h2, body.reader-compact.reader-text-page h3': {
          'font-size': '1.3em !important',
          'line-height': '1.25 !important',
          margin: '0.6em 0 !important'
        },
        'body.reader-compact.reader-text-page img, body.reader-compact.reader-text-page svg': {
          'max-height': '24vh !important'
        },
        // Al achicarse deja de llenar la columna: la que va sola en su párrafo se centra
        'body .reader-illustration': { display: 'block', 'margin-left': 'auto', 'margin-right': 'auto' },
        // La palabra que se consulta en el diccionario queda marcada con el acento de la app
        '::selection': { background: 'var(--reader-selection)', color: 'var(--reader-selection-text)' }
      });
      this.applyTheme(this.dark());
      this.applyFontSize(this.fontSize());

      this.rendition.on('relocated', (location: EpubLocation) => {
        this.lastLocation = location;
        this.zone.run(() => {
          if (this.userMoved) this.locationChange.emit(location.start.cfi);
          this.chapterChange.emit(this.chapterFor(location.start.href));
          this.emitProgress(location);
        });
      });
      // Cambió el tamaño del visor o de la ventana: epub.js avisa antes de recolocar
      this.rendition.on('resized', () => (this.userMoved = false));
      // Los enlaces dentro del libro (notas, referencias) también son moverse
      this.rendition.hooks.content.register((contents: { document: Document }) => {
        const body = contents.document.body;
        body.classList.toggle('reader-compact', this.viewer().nativeElement.clientWidth < COMPACT_WIDTH);
        // Sin idioma el navegador no corta palabras, y el texto justificado queda lleno de huecos
        const language = this.book?.packaging?.metadata?.language;
        const root = contents.document.documentElement;
        if (language && !root.getAttribute('lang')) root.setAttribute('lang', language);
        if ((body.textContent?.trim().length ?? 0) <= TEXT_PAGE_CHARS) return;
        body.classList.add('reader-text-page');
        // Las que comparten párrafo con texto (capitulares, íconos) no se tocan
        for (const image of body.querySelectorAll('img, svg')) {
          const block = image.closest('p, div, figure, section, body');
          if (!block?.textContent?.trim()) image.classList.add('reader-illustration');
        }
      });
      this.rendition.hooks.content.register((contents: { on(event: string, done: () => void): void }) =>
        contents.on('linkClicked', () => (this.userMoved = true))
      );
      // Toques y deslizamientos sobre el texto: ocurren dentro del marco y no llegan al visor
      this.rendition.on('click', (event: MouseEvent, contents: { window: Window }) => {
        const frame = contents.window.frameElement?.getBoundingClientRect().left ?? 0;
        this.zone.run(() => this.onPageClick(event, frame + event.clientX, contents.window));
      });
      this.rendition.on('touchstart', (event: TouchEvent) => {
        this.touchStartX = event.changedTouches[0]?.screenX ?? 0;
      });
      this.rendition.on('touchend', (event: TouchEvent, contents: { window: Window }) => {
        if (contents.window.getSelection()?.toString()) return;
        const delta = (event.changedTouches[0]?.screenX ?? 0) - this.touchStartX;
        if (Math.abs(delta) < 60) return;
        this.zone.run(() => (delta < 0 ? this.next() : this.prev()));
      });
      // Teclas dentro del iframe del libro
      this.rendition.on('keydown', (event: KeyboardEvent) => this.zone.run(() => this.onKey(event)));
      // Selección terminada (doble clic o pulsación larga): si es una palabra, a consultarla
      this.rendition.on('selected', (_cfiRange: string, contents: { window: Window }) => {
        const word = extractWord(contents.window.getSelection()?.toString() ?? '');
        if (word) {
          this.zone.run(() => this.wordSelected.emit(word));
        }
      });

      const navigation = await this.book.loaded.navigation;
      this.toc = this.flatten(navigation.toc, 0);
      this.tocSections = this.toc.map((item) => this.findSection(item.href.split('#')[0])?.index ?? -1);
      this.tocLoaded.emit(this.toc);

      const start = this.initialLocation();
      try {
        if (start) {
          await this.displaySettled(start);
        } else {
          await this.rendition.display();
        }
      } catch {
        // CFI guardado inválido (p. ej. archivo sustituido): empezar por el principio
        await this.rendition.display();
      }
      this.ready.set(true);
      this.loaded.emit();
      this.watchViewerSize();

      // Páginas virtuales: se calculan en segundo plano (o se recuperan de la caché)
      void this.prepareLocations();
    } catch (e) {
      console.error(e);
      this.error.set('No se pudo abrir el EPUB');
    }
  }

  /**
   * Divide el libro en localizaciones de tamaño fijo para saber cuánto texto
   * tiene cada sección (y el porcentaje leído). Es costoso en libros grandes,
   * así que el resultado se cachea en localStorage por libro.
   */
  private async prepareLocations(): Promise<void> {
    if (!this.book) return;
    const bookKey = this.cacheKey();
    const key = bookKey ? locationsCacheKey(bookKey, this.data().byteLength) : null;
    try {
      if (bookKey && key) dropStaleLocations(localStorage, bookKey, key);
      const cached = key ? localStorage.getItem(key) : null;
      if (cached) {
        this.book.locations.load(cached);
      } else {
        await this.book.locations.generate(CHARS_PER_LOCATION);
        if (key) {
          try {
            localStorage.setItem(key, this.book.locations.save());
          } catch {
            /* sin espacio: se recalculará la próxima vez */
          }
        }
      }
      this.sectionChars = this.countSectionChars();
      this.locationsReady = true;
      if (this.lastLocation) {
        this.emitProgress(this.lastLocation);
      }
    } catch (e) {
      console.warn('No se pudieron calcular las páginas del EPUB', e);
    }
  }

  /** Texto de cada sección: nº de localizaciones que caen en ella × caracteres por localización. */
  private countSectionChars(): number[] {
    if (!this.book) return [];
    const counts: number[] = [];
    this.book.spine.each(() => counts.push(0));
    const cfis: string[] = JSON.parse(this.book.locations.save());
    for (const cfi of cfis) {
      // epubcfi(/6/N!…): N/2 − 1 es la posición de la sección en el spine
      const step = /^epubcfi\(\/6\/(\d+)/.exec(cfi);
      const index = step ? Number(step[1]) / 2 - 1 : -1;
      if (index >= 0 && index < counts.length) counts[index] += CHARS_PER_LOCATION;
    }
    return counts;
  }

  /**
   * Página actual y total con la maquetación actual. Las secciones ya abiertas
   * cuentan sus pantallas reales; el resto se estima por su cantidad de texto,
   * así que el total se afina a medida que se lee.
   */
  private realPages(location: EpubLocation): { page: number; totalPages: number } | null {
    const displayed = location.start.displayed;
    const viewer = this.viewer().nativeElement;
    const key = `${this.appliedFontSize}|${viewer.clientWidth}x${viewer.clientHeight}`;
    if (key !== this.layoutKey) {
      this.layoutKey = key;
      this.measuredScreens.clear();
    }
    if (displayed?.total) {
      this.measuredScreens.set(location.start.index, displayed.total);
    }
    if (!this.locationsReady || this.sectionChars.length === 0) return null;

    const perScreen = this.charsPerScreen(viewer);
    let before = 0;
    let total = 0;
    this.sectionChars.forEach((chars, index) => {
      const screens = this.measuredScreens.get(index) ?? Math.max(1, Math.round(chars / perScreen));
      if (index < location.start.index) before += screens;
      total += screens;
    });
    return { page: Math.min(total, before + (displayed?.page ?? 1)), totalPages: total };
  }

  /** Caracteres que entran en una pantalla: medido en lo ya leído o, si aún no hay datos, estimado. */
  private charsPerScreen(viewer: HTMLElement): number {
    let chars = 0;
    let screens = 0;
    for (const [index, count] of this.measuredScreens) {
      // Las secciones muy cortas (portada, dedicatoria) no son representativas
      if (this.sectionChars[index] >= 3 * CHARS_PER_LOCATION) {
        chars += this.sectionChars[index];
        screens += count;
      }
    }
    if (screens > 0) return chars / screens;
    // ~0,5 em de ancho por carácter y 1,7 em de alto por línea, más los espacios entre párrafos
    const fontPx = 16 * ((this.appliedFontSize ?? 100) / 100);
    return Math.max(200, (viewer.clientWidth * viewer.clientHeight) / (1.1 * fontPx * fontPx));
  }

  private emitProgress(location: EpubLocation): void {
    const displayed = location.start.displayed;
    const pages = this.realPages(location);
    const page = pages?.page ?? null;
    const totalPages = pages?.totalPages ?? null;
    const locations = this.locationsReady && this.book ? this.book.locations.length() : 0;
    let percentage: number | null = null;
    if (locations > 0) {
      percentage = Math.round(this.book!.locations.percentageFromCfi(location.start.cfi) * 100);
    }
    this.progressChange.emit({
      page,
      totalPages,
      percentage,
      chapterPage: displayed?.page ?? null,
      chapterTotal: displayed?.total ?? null,
      span: locations > 0 ? this.visibleSpan(location, locations) : null,
      atEnd: !!location.atEnd,
      estimatedPages:
        locations > 0 ? Math.max(1, Math.round((locations * CHARS_PER_LOCATION) / CHARS_PER_PAGE)) : null
    });
  }

  /** La parte del libro que se ve; si no llega a una localización, cuenta como una. */
  private visibleSpan(location: EpubLocation, locations: number): Span {
    const at = (cfi: string) => this.book!.locations.percentageFromCfi(cfi);
    const step = 1 / locations;
    const from = Math.min(at(location.start.cfi), 1 - step);
    const to = location.atEnd ? 1 : Math.max(location.end ? at(location.end.cfi) : 0, from + step);
    return { from, to: Math.min(1, to) };
  }

  private onKey(event: KeyboardEvent): void {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'f') {
      event.preventDefault();
      this.searchRequested.emit();
      return;
    }
    if (event.key === 'Escape') {
      this.escapePressed.emit();
      return;
    }
    if (event.key === 'ArrowRight' || event.key === 'PageDown') this.next();
    if (event.key === 'ArrowLeft' || event.key === 'PageUp') this.prev();
  }

  // --- búsqueda dentro del libro ---

  /**
   * Busca en todas las secciones con el motor propio ({@link searchSections}): epub.js no cruza
   * nodos de texto, no ignora las tildes y entrega como mucho una coincidencia por ventana de nodos.
   */
  search(query: string, handlers: SearchHandlers): SearchRun {
    const needle = normalizeQuery(query);
    const book = this.book;
    let cancelled = false;
    const run: SearchRun = { cancel: () => (cancelled = true) };
    if (!book || !needle) {
      queueMicrotask(() => handlers.onDone({ truncated: false, noText: false }));
      return run;
    }

    const sections: SearchableSection[] = [];
    book.spine.each((section: Section) =>
      sections.push({
        index: section.index,
        // El documento se pide aparte: el que epub.js guarda en la sección es el de la pantalla
        load: () => book.load(section.url) as Promise<Document>,
        cfiFromRange: (range) => section.cfiFromRange(range)
      })
    );
    searchSections(sections, needle, {
      limit: MAX_HITS,
      isCancelled: () => cancelled || this.destroyed,
      labelFor: (section) => this.labelForSection(section.index),
      onHits: (hits) => handlers.onHits(hits),
      onProgress: (done, total) => handlers.onProgress(done, total)
    })
      .then((summary) => {
        if (!cancelled && !this.destroyed) handlers.onDone(summary);
      })
      .catch((error) => {
        console.warn('No se pudo buscar en el libro', error);
        if (!cancelled && !this.destroyed) handlers.onDone({ truncated: false, noText: false, failed: true });
      });
    return run;
  }

  /**
   * Lleva al resultado y lo marca un momento. Ir a un resultado no es avanzar: no se informa como
   * un cambio de posición, así que no se guarda ni cuenta como lectura hasta que se siga leyendo.
   */
  async open(hit: SearchHit): Promise<boolean> {
    const cfi = hit.target;
    if (typeof cfi !== 'string' || !this.rendition) return false;
    this.userMoved = false;
    try {
      // Se reutiliza el recolocado de las anclas: sin él, epub.js puede quedarse unas páginas antes
      await this.displaySettled(cfi);
    } catch (error) {
      console.warn('No se pudo llegar al resultado', error);
      return false;
    }
    this.markHit(cfi);
    return true;
  }

  /** Dónde se está, para poder volver tras mirar resultados. */
  point(): ReaderPoint | null {
    const cfi = this.lastLocation?.start.cfi;
    return cfi ? { cfi } : null;
  }

  async returnTo(point: ReaderPoint): Promise<void> {
    if (!('cfi' in point)) return;
    this.userMoved = false;
    this.clearMark();
    await this.displaySettled(point.cfi);
  }

  /** El capítulo de una sección: la última entrada del índice que empieza en ella o antes. */
  private labelForSection(index: number): string {
    let label: string | null = null;
    let best = -1;
    this.toc.forEach((item, i) => {
      const at = this.tocSections[i];
      if (at >= 0 && at <= index && at >= best) {
        best = at;
        label = item.label;
      }
    });
    return label ?? 'Inicio del libro';
  }

  private markHit(cfi: string): void {
    this.clearMark();
    try {
      this.rendition?.annotations.highlight(cfi, {}, undefined, 'epub-search-hit', {
        fill: '#f59e0b',
        'fill-opacity': '0.45',
        'mix-blend-mode': 'multiply'
      });
      this.markedCfi = cfi;
      this.markTimer = setTimeout(() => this.clearMark(), HIT_MARK_MS);
    } catch (error) {
      console.warn('No se pudo marcar el resultado', error);
    }
  }

  private clearMark(): void {
    if (this.markTimer) clearTimeout(this.markTimer);
    this.markTimer = null;
    if (this.markedCfi) {
      try {
        this.rendition?.annotations.remove(this.markedCfi, 'highlight');
      } catch {
        /* el libro ya no está */
      }
      this.markedCfi = null;
    }
  }

  private flatten(items: NavItem[], level: number): EpubTocItem[] {
    const result: EpubTocItem[] = [];
    for (const item of items) {
      // El href se guarda ya traducido a la ruta de la sección (ver findSection)
      const [path, fragment] = item.href.split('#');
      const section = this.findSection(path);
      const href = section ? section.href + (fragment ? `#${fragment}` : '') : item.href;
      result.push({ label: item.label.trim(), href, level });
      if (item.subitems?.length) {
        result.push(...this.flatten(item.subitems, level + 1));
      }
    }
    return result;
  }

  private chapterFor(href: string): string | null {
    const path = href.split('#')[0];
    const match = this.toc.find((item) => item.href.split('#')[0] === path)
      ?? this.toc.find((item) => path.endsWith(item.href.split('#')[0]));
    return match?.label ?? null;
  }

  // --- gestos táctiles ---

  /** Los márgenes de la hoja son de la app; el texto, del marco del libro. */
  protected onMarginClick(event: MouseEvent): void {
    this.onPageClick(event, event.clientX, window);
  }

  private onPageClick(event: MouseEvent, x: number, view: Window): void {
    if ((event.target as Element | null)?.closest?.('a') || view.getSelection()?.toString()) return;
    const { left, width } = this.viewer().nativeElement.getBoundingClientRect();
    this.zoneTap.emit(tapZone(x - left, width));
  }

  onTouchStart(event: TouchEvent): void {
    this.touchStartX = event.changedTouches[0]?.clientX ?? 0;
  }

  onTouchEnd(event: TouchEvent): void {
    const delta = (event.changedTouches[0]?.clientX ?? 0) - this.touchStartX;
    if (Math.abs(delta) < 60) return;
    delta < 0 ? this.next() : this.prev();
  }
}
