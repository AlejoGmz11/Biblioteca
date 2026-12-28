import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  NgZone,
  afterNextRender,
  afterRenderEffect,
  effect,
  inject,
  input,
  model,
  output,
  signal,
  untracked,
  viewChild,
  viewChildren
} from '@angular/core';
import type { PDFDocumentLoadingTask, PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist';
import { normalizeQuery } from '../../core/utils/search-text';
import { BookSearcher, MAX_HITS, ReaderPoint, SearchHandlers, SearchHit, SearchRun } from './book-search';
import { PdfPageView } from './pdf-page-view';
import { ItemRange, PdfTextItem, matchRanges, searchPages } from './pdf-search';
import { wordFromSelection } from './reader-words';
import { TapZone, tapZone } from './tap-zone';

export interface PdfChapter {
  title: string;
  page: number;
}

type PdfJs = typeof import('pdfjs-dist');

/** Dónde están los recursos de pdf.js que copia angular.json (el worker y lo que usa para leer fuentes e imágenes). */
const PDFJS_ASSETS = '/assets/pdfjs';

/** Espera tras el último cambio de selección antes de ver si es una palabra: así no se consulta mientras se arrastra. */
const SELECTION_SETTLE_MS = 350;

/** Cuánto queda marcado un resultado de la búsqueda al llegar a él. */
const HIT_MARK_MS = 3500;

/** Hasta cuándo se espera a que una página termine de dibujarse tras ir a ella. */
const RENDER_WAIT_MS = 4000;

/**
 * Lector de PDF sobre pdf.js. Dos modos: página a página (con gestos táctiles)
 * y desplazamiento continuo (con las páginas cercanas dibujadas y las lejanas liberadas).
 * Cada página lleva una capa de texto invisible pero seleccionable, así que se puede consultar
 * una palabra en el diccionario y buscar en el libro. El documento llega ya descargado
 * (ArrayBuffer) para no depender de que el token JWT siga vivo durante toda la lectura.
 */
@Component({
  selector: 'app-pdf-reader',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block h-full w-full' },
  template: `
    <div
      #container
      class="h-full w-full overflow-auto"
      [class.flex]="mode() === 'page'"
      [class.items-center]="mode() === 'page'"
      [class.justify-center]="mode() === 'page'"
      (touchstart)="onTouchStart($event)"
      (touchend)="onTouchEnd($event)"
      (click)="onClick($event)"
    >
      @if (error()) {
        <p class="m-auto p-6 text-center text-sm text-red-600 dark:text-red-400" role="alert">{{ error() }}</p>
      } @else if (!ready()) {
        <p class="m-auto p-6 text-sm text-slate-500" role="status">Preparando el documento…</p>
      }

      @if (mode() === 'page') {
        <div #pageBox class="pdf-page m-auto shadow-md" role="group" [attr.aria-label]="'Página ' + page()" [class.hidden]="!ready()"></div>
      } @else {
        <div class="mx-auto flex flex-col items-center gap-4 py-4">
          @for (n of pageNumbers(); track n) {
            <div
              #scrollBox
              class="pdf-page shadow-lg"
              role="group"
              [attr.data-page]="n"
              [style.width.px]="pageSize().width"
              [style.height.px]="pageSize().height"
              [attr.aria-label]="'Página ' + n"
            ></div>
          }
        </div>
      }
    </div>
  `
})
export class PdfReaderComponent implements BookSearcher {
  private readonly zone = inject(NgZone);
  private readonly destroyRef = inject(DestroyRef);

  readonly data = input.required<ArrayBuffer>();
  readonly mode = input<'page' | 'scroll'>('page');
  /** Multiplicador sobre el ajuste al ancho (1 = ancho completo). */
  readonly zoom = input(1);
  readonly page = model(1);

  readonly totalPages = output<number>();
  /** Capítulos del índice del PDF (si lo tiene), con su página de inicio. */
  readonly outlineLoaded = output<PdfChapter[]>();
  readonly loaded = output<void>();
  /** Palabra suelta seleccionada en la página (para el diccionario). */
  readonly wordSelected = output<string>();
  /** Toque en la página (sin texto seleccionado). */
  readonly zoneTap = output<TapZone>();
  /** Si el documento tiene texto: falso en un PDF escaneado, que es solo imagen. */
  readonly textAvailable = output<boolean>();

  protected readonly ready = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly pageNumbers = signal<number[]>([]);
  /** Tamaño CSS de página (modo scroll) para reservar espacio antes de renderizar. */
  protected readonly pageSize = signal({ width: 0, height: 0 });

  private readonly container = viewChild.required<ElementRef<HTMLDivElement>>('container');
  private readonly pageBox = viewChild<ElementRef<HTMLDivElement>>('pageBox');

  private pdfjs: PdfJs | null = null;
  private loadingTask: PDFDocumentLoadingTask | null = null;
  private doc: PDFDocumentProxy | null = null;
  private destroyed = false;
  private scrollListener: (() => void) | null = null;
  private scrollTimer: ReturnType<typeof setTimeout> | null = null;
  /** La página que se ve en modo página. */
  private singleView: PdfPageView | null = null;
  /** Las páginas del modo scroll, con las que están dibujadas en `rendered`. */
  private scrollViews = new Map<number, PdfPageView>();
  private rendered = new Set<number>();
  private touchStartX = 0;
  private resizeObserver: ResizeObserver | null = null;
  private suppressPageEmit = false;
  /** Clave zoom/modo con la que se montó el modo scroll; evita reconstruirlo por cambios de página. */
  private scrollSetupKey: string | null = null;
  /** Última página detectada por el seguimiento del scroll, para no volver a desplazar hacia ella. */
  private observerPage: number | null = null;
  /** Montajes del modo scroll: uno más reciente invalida a los anteriores (son asíncronos). */
  private setupVersion = 0;
  /** Escala vigente del modo scroll; null mientras no está montado. */
  private readonly scrollScale = signal<number | null>(null);
  /** Se incrementa al terminar cada montaje: re-dispara el enganche del seguimiento. */
  private readonly scrollReady = signal(0);
  private pendingScrollPage: number | null = null;
  private readonly scrollBoxes = viewChildren<ElementRef<HTMLDivElement>>('scrollBox');
  private lastWidth = 0;
  private lastHeight = 0;
  private resizeTimer: ReturnType<typeof setTimeout> | null = null;

  // Búsqueda y selección
  private lastNeedle = '';
  /** Lo que se marca en una página al llegar a un resultado. */
  private pendingMark: { page: number; ranges: ItemRange[] } | null = null;
  private markTimer: ReturnType<typeof setTimeout> | null = null;
  private selectionTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly onSelectionChange = () => {
    if (this.selectionTimer) clearTimeout(this.selectionTimer);
    this.selectionTimer = setTimeout(() => this.checkSelection(), SELECTION_SETTLE_MS);
  };

  constructor() {
    afterNextRender(() => {
      void this.load();
      // Fuera de Angular: la selección cambia con cada movimiento del puntero
      this.zone.runOutsideAngular(() => document.addEventListener('selectionchange', this.onSelectionChange));
    });

    // Los recuadros del modo scroll ya están en el DOM: enganchar el seguimiento del scroll
    afterRenderEffect(() => {
      const boxes = this.scrollBoxes().map((box) => box.nativeElement);
      const scale = this.scrollScale();
      this.scrollReady();
      if (this.mode() !== 'scroll' || !boxes.length || scale === null) return;
      untracked(() => this.attachScrollTracking(boxes, scale));
    });

    effect(() => {
      const page = this.page();
      const zoom = this.zoom();
      const mode = this.mode();
      if (!this.doc) return;
      if (mode === 'page') {
        this.scrollSetupKey = null;
        void this.renderSinglePage(page, zoom);
        return;
      }
      this.singleView = null;
      const key = `${mode}:${zoom}`;
      if (key !== this.scrollSetupKey) {
        // Cambió el zoom o el modo: reconstruir las páginas
        this.scrollSetupKey = key;
        void this.setupScrollMode(zoom, page);
      } else if (page !== this.observerPage) {
        // Cambió la página desde la barra o el teclado: solo desplazar
        this.scrollToPage(page);
      }
    });

    this.destroyRef.onDestroy(() => {
      this.destroyed = true;
      // En el servidor no hay `document`: el escuchador solo se puso en el navegador
      if (typeof document !== 'undefined') document.removeEventListener('selectionchange', this.onSelectionChange);
      if (this.selectionTimer) clearTimeout(this.selectionTimer);
      if (this.markTimer) clearTimeout(this.markTimer);
      this.singleView?.release();
      this.releaseScrollViews();
      this.detachScrollTracking();
      this.resizeObserver?.disconnect();
      if (this.resizeTimer) clearTimeout(this.resizeTimer);
      // En pdf.js v6 el ciclo de vida lo gestiona la tarea de carga
      void this.loadingTask?.destroy();
    });
  }

  private async load(): Promise<void> {
    try {
      const pdfjs = await import('pdfjs-dist');
      this.pdfjs = pdfjs;
      pdfjs.GlobalWorkerOptions.workerSrc = `${PDFJS_ASSETS}/pdf.worker.min.mjs`;
      // pdf.js transfiere el buffer al worker: pasamos una copia para poder reutilizar el original
      this.loadingTask = pdfjs.getDocument({
        data: this.data().slice(0),
        // Sin estos recursos no se lee el texto de los PDF que usan fuentes sin incrustar o codificaciones propias
        cMapUrl: `${PDFJS_ASSETS}/cmaps/`,
        cMapPacked: true,
        standardFontDataUrl: `${PDFJS_ASSETS}/standard_fonts/`,
        wasmUrl: `${PDFJS_ASSETS}/wasm/`,
        iccUrl: `${PDFJS_ASSETS}/iccs/`
      });
      this.doc = await this.loadingTask.promise;
      this.totalPages.emit(this.doc.numPages);
      this.ready.set(true);
      this.loaded.emit();
      void this.loadOutline();
      void this.detectText();

      const el = this.container().nativeElement;
      this.lastWidth = el.clientWidth;
      this.lastHeight = el.clientHeight;
      this.resizeObserver = new ResizeObserver(() => {
        // Ancho y alto (en modo página la página entera se ajusta al panel); con debounce
        const { clientWidth: width, clientHeight: height } = el;
        if (Math.abs(width - this.lastWidth) < 4 && Math.abs(height - this.lastHeight) < 4) return;
        this.lastWidth = width;
        this.lastHeight = height;
        if (this.resizeTimer) clearTimeout(this.resizeTimer);
        this.resizeTimer = setTimeout(() => this.zone.run(() => this.rerender()), 150);
      });
      this.resizeObserver.observe(this.container().nativeElement);

      if (this.mode() === 'page') {
        await this.renderSinglePage(this.page(), this.zoom());
      } else {
        this.scrollSetupKey = `${this.mode()}:${this.zoom()}`;
        await this.setupScrollMode(this.zoom(), this.page());
      }
    } catch (e) {
      console.error(e);
      this.error.set('No se pudo abrir el PDF');
    }
  }

  /**
   * Resuelve el índice del PDF a números de página. Cada entrada apunta a un
   * "destino" (explícito o con nombre) cuyo primer elemento es la referencia
   * de la página; pdf.js la traduce a índice.
   */
  private async loadOutline(): Promise<void> {
    if (!this.doc) return;
    try {
      const outline = await this.doc.getOutline();
      if (!outline?.length) return;
      const chapters: PdfChapter[] = [];
      for (const item of outline) {
        const dest = typeof item.dest === 'string' ? await this.doc.getDestination(item.dest) : item.dest;
        const ref = dest?.[0];
        if (!ref || typeof ref !== 'object') continue;
        const index = await this.doc.getPageIndex(ref);
        chapters.push({ title: item.title, page: index + 1 });
      }
      chapters.sort((a, b) => a.page - b.page);
      this.outlineLoaded.emit(chapters);
    } catch {
      // Sin índice utilizable: el lector muestra solo página X de N
    }
  }

  /**
   * Un PDF escaneado es solo imagen: no tiene texto que seleccionar ni buscar. Se mira en unas
   * pocas páginas repartidas por el libro (el reconocimiento óptico de caracteres queda fuera).
   */
  private async detectText(): Promise<void> {
    const doc = this.doc;
    if (!doc) return;
    const last = doc.numPages;
    const sample = [...new Set([1, 2, 3, Math.ceil(last / 2), last - 1, last])].filter((n) => n >= 1 && n <= last);
    let hasText = false;
    for (const n of sample) {
      try {
        const content = await (await doc.getPage(n)).getTextContent();
        if (content.items.some((item) => 'str' in item && item.str.trim() !== '')) {
          hasText = true;
          break;
        }
      } catch {
        // Una página ilegible no decide por todo el libro
      }
      if (this.destroyed) return;
    }
    this.zone.run(() => this.textAvailable.emit(hasText));
  }

  /** El contenedor cambió de tamaño (giro del móvil, ventana): reajustar al ancho. */
  private rerender(): void {
    if (!this.doc || !this.ready()) return;
    if (this.mode() === 'page') {
      void this.renderSinglePage(this.page(), this.zoom());
    } else {
      this.scrollSetupKey = `${this.mode()}:${this.zoom()}`;
      void this.setupScrollMode(this.zoom(), this.page());
    }
  }

  private scrollToPage(pageNumber: number): void {
    const target = this.container().nativeElement.querySelector<HTMLElement>(`.pdf-page[data-page="${pageNumber}"]`);
    if (!target) return;
    this.suppressPageEmit = true;
    target.scrollIntoView({ block: 'start' });
    setTimeout(() => (this.suppressPageEmit = false), 300);
  }

  /**
   * Escala de ajuste. En modo página la página completa cabe en el panel
   * (ancho y alto, como en Apple Books); en modo scroll se ajusta al ancho.
   */
  private async fitScale(pageNumber: number, zoom: number, fit: 'width' | 'page' = 'width'): Promise<number> {
    const page = await this.doc!.getPage(pageNumber);
    const base = page.getViewport({ scale: 1 });
    const el = this.container().nativeElement;
    const availableWidth = Math.max(200, el.clientWidth - 32);
    const byWidth = availableWidth / base.width;
    if (fit === 'width') {
      return byWidth * zoom;
    }
    const availableHeight = Math.max(200, el.clientHeight - 32);
    return Math.min(byWidth, availableHeight / base.height) * zoom;
  }

  private async renderSinglePage(pageNumber: number, zoom: number): Promise<void> {
    const box = this.pageBox()?.nativeElement;
    if (!this.doc || !this.pdfjs || !box) return;
    const safePage = Math.min(Math.max(1, pageNumber), this.doc.numPages);
    const scale = await this.fitScale(safePage, zoom, 'page');
    const page = await this.doc.getPage(safePage);
    if (this.singleView?.box !== box) this.singleView = new PdfPageView(box, this.pdfjs);
    const view = this.singleView;
    await view.render(page, safePage, scale);
    this.applyPendingMark(view);
    this.container().nativeElement.scrollTop = 0;
  }

  /**
   * Prepara el modo scroll: calcula la escala y reserva el espacio de las
   * páginas. El seguimiento se engancha en {@link attachScrollTracking} cuando
   * Angular ya ha pintado los recuadros (afterRenderEffect sobre viewChildren).
   */
  private async setupScrollMode(zoom: number, currentPage: number): Promise<void> {
    if (!this.doc) return;
    const version = ++this.setupVersion;
    this.detachScrollTracking();
    this.releaseScrollViews();
    // Sin escala no se engancha el seguimiento: evita montajes con la escala anterior
    this.scrollScale.set(null);
    const scale = await this.fitScale(1, zoom);
    if (version !== this.setupVersion) return; // otro montaje más reciente tomó el relevo
    const first = await this.doc.getPage(1);
    const viewport = first.getViewport({ scale });
    this.pendingScrollPage = Math.min(Math.max(1, currentPage), this.doc.numPages);
    this.pageSize.set({ width: Math.floor(viewport.width), height: Math.floor(viewport.height) });
    this.pageNumbers.set(Array.from({ length: this.doc.numPages }, (_, i) => i + 1));
    this.scrollScale.set(scale);
    this.scrollReady.update((v) => v + 1);
  }

  /**
   * Seguimiento del scroll con geometría explícita (en lugar de IntersectionObserver, que depende de
   * frames de render): dibuja las páginas cercanas al viewport, libera las lejanas para no gastar
   * memoria en un libro largo y marca como actual la más visible. Las posiciones se miden contra el
   * contenedor del scroll, no contra el padre posicionado de cada recuadro.
   */
  private attachScrollTracking(boxes: readonly HTMLElement[], scale: number): void {
    const pdfjs = this.pdfjs;
    if (!pdfjs) return;
    this.detachScrollTracking();
    const version = this.setupVersion;
    this.releaseScrollViews();
    this.scrollViews = new Map(boxes.map((box) => [Number(box.dataset['page']), new PdfPageView(box, pdfjs)]));
    const container = this.container().nativeElement;

    const update = () => {
      if (version !== this.setupVersion) return;
      const origin = container.getBoundingClientRect().top - container.scrollTop;
      const viewTop = container.scrollTop;
      const viewHeight = container.clientHeight;
      const viewBottom = viewTop + viewHeight;
      let best: { page: number; visible: number } | null = null;
      for (const [n, view] of this.scrollViews) {
        const rect = view.box.getBoundingClientRect();
        const top = rect.top - origin;
        const bottom = top + rect.height;
        // Se dibuja con una pantalla de margen a cada lado; más allá de dos pantallas se libera
        const near = bottom > viewTop - viewHeight && top < viewBottom + viewHeight;
        const far = bottom < viewTop - 2 * viewHeight || top > viewBottom + 2 * viewHeight;
        if (near && !this.rendered.has(n)) {
          this.rendered.add(n);
          void this.renderScrollPage(view, n, scale);
        } else if (far && this.rendered.has(n)) {
          this.rendered.delete(n);
          view.release();
        }
        const visible = Math.max(0, Math.min(bottom, viewBottom) - Math.max(top, viewTop));
        if (visible > 0 && (!best || visible > best.visible)) {
          best = { page: n, visible };
        }
      }
      if (best && !this.suppressPageEmit && best.page !== this.page()) {
        this.observerPage = best.page;
        this.zone.run(() => this.page.set(best!.page));
      }
    };

    this.scrollListener = () => {
      if (this.scrollTimer) return;
      this.scrollTimer = setTimeout(() => {
        this.scrollTimer = null;
        update();
      }, 80);
    };
    this.zone.runOutsideAngular(() =>
      container.addEventListener('scroll', this.scrollListener!, { passive: true })
    );

    // Colocar la vista en la página actual sin que el seguimiento la sobrescriba
    const target = this.pendingScrollPage ?? this.page();
    this.pendingScrollPage = null;
    this.observerPage = target;
    this.scrollToPage(target);
    update();
  }

  private async renderScrollPage(view: PdfPageView, pageNumber: number, scale: number): Promise<void> {
    if (!this.doc) return;
    const page = await this.doc.getPage(pageNumber);
    // Se pudo liberar o rehacer mientras se pedía la página
    if (this.scrollViews.get(pageNumber) !== view || !this.rendered.has(pageNumber)) return;
    await view.render(page, pageNumber, scale);
    this.applyPendingMark(view);
  }

  private detachScrollTracking(): void {
    if (this.scrollListener) {
      this.container().nativeElement.removeEventListener('scroll', this.scrollListener);
      this.scrollListener = null;
    }
    if (this.scrollTimer) {
      clearTimeout(this.scrollTimer);
      this.scrollTimer = null;
    }
  }

  private releaseScrollViews(): void {
    for (const view of this.scrollViews.values()) view.release();
    this.scrollViews = new Map();
    this.rendered = new Set();
  }

  // --- gestos táctiles (modo página) ---

  onTouchStart(event: TouchEvent): void {
    this.touchStartX = event.changedTouches[0]?.clientX ?? 0;
  }

  onTouchEnd(event: TouchEvent): void {
    if (this.mode() !== 'page' || !this.doc) return;
    const element = this.container().nativeElement;
    // Con texto seleccionado se está arrastrando el asa de la selección, y con zoom ancho el
    // gesto desplaza la página: en ninguno de los dos casos se quiere pasar de página
    if (window.getSelection()?.toString()) return;
    if (element.scrollWidth > element.clientWidth + 2) return;
    const delta = (event.changedTouches[0]?.clientX ?? 0) - this.touchStartX;
    if (Math.abs(delta) < 60) return;
    const next = delta < 0 ? this.page() + 1 : this.page() - 1;
    if (next >= 1 && next <= this.doc.numPages) {
      this.page.set(next);
    }
  }

  onClick(event: MouseEvent): void {
    if (window.getSelection()?.toString()) return;
    const { left, width } = this.container().nativeElement.getBoundingClientRect();
    this.zoneTap.emit(tapZone(event.clientX - left, width));
  }

  // --- selección de palabras ---

  /** Si lo seleccionado es una palabra de esta página, se avisa para consultarla en el diccionario. */
  private checkSelection(): void {
    const selection = window.getSelection();
    if (!selection || selection.isCollapsed || selection.rangeCount === 0) return;
    if (!this.container().nativeElement.contains(selection.getRangeAt(0).commonAncestorContainer)) return;
    const word = wordFromSelection(selection);
    if (word) this.zone.run(() => this.wordSelected.emit(word));
  }

  // --- buscar en el libro ---

  /** Busca en todas las páginas, pidiendo el texto de cada una cuando le toca. */
  search(query: string, handlers: SearchHandlers): SearchRun {
    const needle = normalizeQuery(query);
    const doc = this.doc;
    let cancelled = false;
    const run: SearchRun = { cancel: () => (cancelled = true) };
    if (!doc || !needle) {
      queueMicrotask(() => handlers.onDone({ truncated: false, noText: false }));
      return run;
    }
    this.lastNeedle = needle;
    searchPages(
      { numPages: doc.numPages, textOf: (n) => this.textOf(n) },
      needle,
      {
        limit: MAX_HITS,
        isCancelled: () => cancelled || this.destroyed,
        onHits: (hits) => handlers.onHits(hits),
        onProgress: (done, total) => handlers.onProgress(done, total)
      }
    )
      .then((summary) => {
        if (!cancelled && !this.destroyed) handlers.onDone(summary);
      })
      .catch((error) => {
        console.warn('No se pudo buscar en el PDF', error);
        if (!cancelled && !this.destroyed) handlers.onDone({ truncated: false, noText: false, failed: true });
      });
    return run;
  }

  /** Lleva a la página del resultado y marca lo encontrado un momento. */
  async open(hit: SearchHit): Promise<boolean> {
    const target = hit.target;
    if (typeof target === 'string' || !this.doc) return false;
    this.clearMark();
    const ranges = await this.hitRanges(target.page, target.index);
    this.pendingMark = { page: target.page, ranges };
    this.page.set(target.page);
    if (!(await this.untilRendered(target.page))) return false;
    this.markTimer = setTimeout(() => this.clearMark(), HIT_MARK_MS);
    return true;
  }

  /** Dónde se está, para poder volver tras mirar resultados. */
  point(): ReaderPoint | null {
    return this.doc ? { page: this.page() } : null;
  }

  async returnTo(point: ReaderPoint): Promise<void> {
    if (!('page' in point)) return;
    this.clearMark();
    this.page.set(point.page);
    await this.untilRendered(point.page);
  }

  private async textOf(pageNumber: number): Promise<PdfTextItem[]> {
    const page = await this.doc!.getPage(pageNumber);
    // El contenido marcado (sin texto) no cuenta: solo los trozos con `str`
    const items = (await page.getTextContent()).items.flatMap((item) => ('str' in item ? [{ str: item.str, hasEOL: item.hasEOL }] : []));
    this.releaseIfHidden(page, pageNumber);
    return items;
  }

  /** Una página que no se está viendo no necesita guardar lo que pdf.js sabe de ella. */
  private releaseIfHidden(page: PDFPageProxy, pageNumber: number): void {
    if (this.viewOf(pageNumber)?.ready) return;
    void page.cleanup();
  }

  /** Lo que hay que marcar para el resultado `index` de una página, con el texto de esa página. */
  private async hitRanges(pageNumber: number, index: number): Promise<ItemRange[]> {
    const matches = matchRanges(await this.textOf(pageNumber), this.lastNeedle);
    return matches[index] ?? [];
  }

  private viewOf(pageNumber: number): PdfPageView | null {
    if (this.mode() === 'page') {
      return this.singleView?.pageNumber === pageNumber ? this.singleView : null;
    }
    return this.scrollViews.get(pageNumber) ?? null;
  }

  /** Espera a que la página esté dibujada con su texto; falso si tarda demasiado. */
  private async untilRendered(pageNumber: number): Promise<boolean> {
    const deadline = Date.now() + RENDER_WAIT_MS;
    while (!this.destroyed && Date.now() < deadline) {
      const view = this.viewOf(pageNumber);
      if (view?.ready) {
        this.applyPendingMark(view);
        return true;
      }
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    return false;
  }

  /** Cuando una página termina de dibujarse, se le pone la marca del resultado si es la suya. */
  private applyPendingMark(view: PdfPageView): void {
    if (this.pendingMark && this.pendingMark.page === view.pageNumber) view.mark(this.pendingMark.ranges);
  }

  private clearMark(): void {
    if (this.markTimer) clearTimeout(this.markTimer);
    this.markTimer = null;
    const mark = this.pendingMark;
    this.pendingMark = null;
    if (mark) this.viewOf(mark.page)?.clearMarks();
  }
}
