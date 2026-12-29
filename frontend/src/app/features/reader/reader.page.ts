import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  Injector,
  NgZone,
  afterNextRender,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
  viewChild
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { HttpErrorResponse } from '@angular/common/http';
import { Router, RouterLink } from '@angular/router';
import { Subject, debounceTime } from 'rxjs';
import { Book, ReadingSession, ReadingStatus } from '../../core/models';
import { BookService } from '../../core/services/book.service';
import { EbookService } from '../../core/services/ebook.service';
import { EbookCacheService } from '../../core/services/ebook-cache.service';
import { ReadingPosition, ReadingSyncService, choosePosition } from '../../core/services/reading-sync.service';
import { SeoService } from '../../core/services/seo.service';
import { SessionTimeoutService } from '../../core/services/session-timeout.service';
import { ThemeService } from '../../core/services/theme.service';
import { ToastService } from '../../core/services/toast.service';
import { formatBytes } from '../../core/utils/file-download';
import { isUnreachable } from '../../core/utils/http-errors';
import { localDay } from '../../core/utils/local-date';
import { newId } from '../../core/utils/new-id';
import { IconComponent } from '../../shared/components/icon.component';
import { ClickOutsideDirective } from '../../shared/directives/click-outside.directive';
import { BookSearcher, ReaderPoint, SearchHit } from './book-search';
import { DictionaryPanelComponent, DictionaryRequest } from './dictionary-panel.component';
import { EpubReaderComponent, EpubTocItem, ReadingProgress } from './epub-reader.component';
import { ReaderPhoneControlsComponent } from './reader-phone-controls.component';
import { TapZone } from './tap-zone';
import { ViewportService } from '../../core/services/viewport.service';
import { ExploreBarComponent } from './explore-bar.component';
import { PdfChapter, PdfReaderComponent } from './pdf-reader.component';
import { PanelTab, ReaderPanelComponent } from './reader-panel.component';
import { ReaderNoticeComponent } from './reader-notice.component';
import { ReaderSearchComponent } from './reader-search.component';
import { ReaderTocComponent, ReaderTocItem } from './reader-toc.component';
import { ReadingTracker, Span } from './reading-tracker';

/** Espera sin pasar página antes de guardar la posición. */
const SAVE_DEBOUNCE_MS = 1500;
/** Cada cuánto se envía lo leído mientras el libro sigue abierto. */
const SEND_READING_MS = 60_000;
/** Cuánto se espera, al abrir, a que llegue al servidor lo leído sin conexión. */
const FLUSH_WAIT_MS = 3000;

/**
 * Lector a pantalla completa. Descarga el archivo (a través del interceptor
 * JWT), elige el visor según el formato y sincroniza el progreso con la
 * sesión de lectura: página actual para PDF, ubicación CFI para EPUB. También
 * anota los tramos que se leen y actualiza el estado del libro.
 */
@Component({
  selector: 'app-reader-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RouterLink,
    IconComponent,
    ClickOutsideDirective,
    PdfReaderComponent,
    EpubReaderComponent,
    DictionaryPanelComponent,
    ExploreBarComponent,
    ReaderNoticeComponent,
    ReaderPanelComponent,
    ReaderSearchComponent,
    ReaderTocComponent, ReaderPhoneControlsComponent
  ],
  host: {
    '(window:keydown)': 'onKeydown($event)',
    // Salir, cambiar de app o apagar la pantalla: guardar sin esperar la pausa
    '(window:pagehide)': 'saveAll()',
    '(document:visibilitychange)': 'onVisibilityChange()'
  },
  template: `
    <!-- "Página sobre mesa": fondo suave, página con borde fino y controles sin recuadro -->
    <div class="fixed inset-0 z-40 flex flex-col bg-slate-50 text-slate-900 dark:bg-slate-900 dark:text-slate-100">
      <!-- Barra superior -->
      <header
        role="toolbar"
        aria-label="Controles del lector"
        class="flex flex-wrap items-center gap-1 border-b border-slate-200 bg-white px-2 py-1.5 dark:border-slate-800 dark:bg-slate-900 sm:gap-2 sm:px-4"
        [class.absolute]="viewport.phone()"
        [class.inset-x-0]="viewport.phone()"
        [class.top-0]="viewport.phone()"
        [class.z-30]="viewport.phone()"
        [class.hidden]="!chromeVisible()"
      >
        <a [routerLink]="['/books', id()]" class="icon-btn" aria-label="Volver al libro">
          <app-icon name="arrow-left" [size]="18" />
        </a>
        <div class="min-w-0 flex-1">
          <p class="truncate text-sm font-semibold">{{ book()?.title ?? 'Cargando…' }}</p>
          @if (chapter()) {
            <p class="truncate text-xs text-slate-500 dark:text-slate-400">{{ chapter() }}</p>
          }
        </div>

        @if (book()?.ebookFormat === 'PDF') {
          <!-- En pantallas chicas no hay sitio para las flechas laterales: van aquí -->
          <div class="control-pill" aria-label="Navegación de páginas">
            <button type="button" class="icon-btn sm:!hidden" (click)="turnPage(-1)" [disabled]="!canTurnPage(-1)" aria-label="Página anterior">
              <app-icon name="chevron-left" [size]="16" />
            </button>
            <label class="sr-only" for="page-input">Página actual</label>
            <input
              id="page-input"
              type="number"
              class="h-8 w-14 rounded-md border-0 bg-transparent p-0 text-center text-sm tabular-nums focus:bg-white focus:ring-1 focus:ring-primary-500 dark:focus:bg-slate-900"
              [value]="page()"
              min="1"
              [max]="totalPages()"
              (change)="onPageInput($event)"
            />
            <span class="pr-2 text-xs tabular-nums text-slate-500 dark:text-slate-400" aria-live="polite">/ {{ totalPages() || '…' }}</span>
            <button type="button" class="icon-btn sm:!hidden" (click)="turnPage(1)" [disabled]="!canTurnPage(1)" aria-label="Página siguiente">
              <app-icon name="chevron-right" [size]="16" />
            </button>
          </div>
          <div class="control-pill !hidden sm:!flex" aria-label="Zoom">
            <button type="button" class="icon-btn" (click)="zoomBy(-0.2)" [disabled]="zoom() <= 0.6" aria-label="Reducir">
              <app-icon name="minus" [size]="16" />
            </button>
            <button type="button" class="icon-btn" (click)="zoom.set(1)" aria-label="Ajustar al ancho">
              <app-icon name="arrows-expand" [size]="16" />
            </button>
            <button type="button" class="icon-btn" (click)="zoomBy(0.2)" [disabled]="zoom() >= 3" aria-label="Ampliar">
              <app-icon name="plus" [size]="16" />
            </button>
          </div>
          <button
            type="button"
            class="icon-btn"
            (click)="toggleMode()"
            [attr.aria-pressed]="mode() === 'scroll'"
            [attr.aria-label]="mode() === 'scroll' ? 'Cambiar a modo página' : 'Cambiar a desplazamiento continuo'"
          >
            <app-icon [name]="mode() === 'scroll' ? 'view-columns' : 'bars-arrow-down'" [size]="16" />
          </button>
        }

        @if (book()?.ebookFormat === 'EPUB') {
          <div class="control-pill !hidden sm:!flex" aria-label="Tamaño de letra">
            <button type="button" class="icon-btn" (click)="fontBy(-10)" [disabled]="fontSize() <= 70" aria-label="Letra más pequeña">
              <app-icon name="minus" [size]="16" />
            </button>
            <span class="w-11 text-center text-xs tabular-nums text-slate-600 dark:text-slate-300">{{ fontSize() }} %</span>
            <button type="button" class="icon-btn" (click)="fontBy(10)" [disabled]="fontSize() >= 200" aria-label="Letra más grande">
              <app-icon name="plus" [size]="16" />
            </button>
          </div>
        }

        <!-- Las tres pestañas del panel lateral: cada botón lo abre en la suya o lo cierra si ya está ahí -->
        @if (hasToc()) {
          <button
            type="button"
            [class]="panelButtonClass('toc') + ' max-sm:!hidden'"
            (click)="togglePanel('toc')"
            [attr.aria-pressed]="panel() === 'toc'"
            aria-controls="reader-panel"
            aria-label="Índice"
            title="Índice"
          >
            <app-icon name="list" [size]="16" />
          </button>
        }
        <button
          type="button"
          [class]="panelButtonClass('search')"
          (click)="togglePanel('search')"
          [attr.aria-pressed]="panel() === 'search'"
          aria-controls="reader-panel"
          aria-label="Buscar en el libro"
          title="Buscar en el libro (Ctrl+F)"
        >
          <app-icon name="search" [size]="16" />
        </button>
        <button
          type="button"
          [class]="panelButtonClass('dictionary') + ' max-sm:!hidden'"
          (click)="togglePanel('dictionary')"
          [attr.aria-pressed]="panel() === 'dictionary'"
          aria-controls="reader-panel"
          aria-label="Diccionario"
          title="Diccionario"
        >
          <app-icon name="book-open" [size]="16" />
        </button>
        <button
          type="button"
          class="icon-btn !hidden sm:!inline-flex"
          (click)="theme.toggle()"
          [attr.aria-label]="theme.darkMode() ? 'Activar modo claro' : 'Activar modo oscuro'"
        >
          <app-icon [name]="theme.darkMode() ? 'sun' : 'moon'" [size]="16" />
        </button>
        <button type="button" class="icon-btn !hidden sm:!inline-flex" (click)="download()" [disabled]="downloading()" aria-label="Descargar archivo">
          <app-icon name="download" [size]="16" />
        </button>

        <!-- En pantallas chicas no hay sitio para tantos botones: lo menos usado va en «Más» -->
        <div class="relative sm:hidden" (appClickOutside)="moreOpen.set(false)">
          <button
            type="button"
            class="icon-btn"
            (click)="moreOpen.set(!moreOpen())"
            [attr.aria-expanded]="moreOpen()"
            aria-haspopup="menu"
            aria-label="Más opciones"
          >
            <app-icon name="ellipsis-horizontal" [size]="16" />
          </button>
          @if (moreOpen()) {
            <div
              role="menu"
              aria-label="Más opciones"
              class="absolute right-0 top-full z-30 mt-1 w-60 rounded-xl border border-slate-200 bg-white p-1 text-sm shadow-lg dark:border-slate-700 dark:bg-slate-800"
            >
              @if (book()?.ebookFormat === 'EPUB') {
                <div class="flex items-center justify-between px-2 py-1" role="group" aria-label="Tamaño de letra">
                  <span>Tamaño de letra</span>
                  <span class="control-pill">
                    <button type="button" class="icon-btn" (click)="fontBy(-10)" [disabled]="fontSize() <= 70" aria-label="Letra más pequeña">
                      <app-icon name="minus" [size]="16" />
                    </button>
                    <span class="w-11 text-center text-xs tabular-nums">{{ fontSize() }} %</span>
                    <button type="button" class="icon-btn" (click)="fontBy(10)" [disabled]="fontSize() >= 200" aria-label="Letra más grande">
                      <app-icon name="plus" [size]="16" />
                    </button>
                  </span>
                </div>
              }
              @if (book()?.ebookFormat === 'PDF') {
                <div class="flex items-center justify-between px-2 py-1" role="group" aria-label="Zoom">
                  <span>Zoom</span>
                  <span class="control-pill">
                    <button type="button" class="icon-btn" (click)="zoomBy(-0.2)" [disabled]="zoom() <= 0.6" aria-label="Reducir">
                      <app-icon name="minus" [size]="16" />
                    </button>
                    <button type="button" class="icon-btn" (click)="zoom.set(1)" aria-label="Ajustar al ancho">
                      <app-icon name="arrows-expand" [size]="16" />
                    </button>
                    <button type="button" class="icon-btn" (click)="zoomBy(0.2)" [disabled]="zoom() >= 3" aria-label="Ampliar">
                      <app-icon name="plus" [size]="16" />
                    </button>
                  </span>
                </div>
              }
              <button type="button" role="menuitem" class="flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left hover:bg-slate-100 disabled:opacity-50 dark:hover:bg-slate-700" (click)="theme.toggle(); moreOpen.set(false)">
                <app-icon [name]="theme.darkMode() ? 'sun' : 'moon'" [size]="16" />
                {{ theme.darkMode() ? 'Activar modo claro' : 'Activar modo oscuro' }}
              </button>
              <button type="button" role="menuitem" class="flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left hover:bg-slate-100 disabled:opacity-50 dark:hover:bg-slate-700" [disabled]="downloading()" (click)="download(); moreOpen.set(false)">
                <app-icon name="download" [size]="16" />
                Descargar archivo
              </button>
            </div>
          }
        </div>
      </header>

      <!-- Área de lectura: el libro y, si está abierto, el diccionario a la derecha -->
      <div class="flex min-h-0 flex-1">
      <div class="relative min-h-0 min-w-0 flex-1">
        @if (error()) {
          <div class="flex h-full flex-col items-center justify-center gap-3 p-6 text-center" role="alert">
            <span class="text-camel" aria-hidden="true"><app-icon name="warning" [size]="32" /></span>
            <p class="font-medium">{{ error() }}</p>
            <a [routerLink]="['/books', id()]" class="btn-primary">Volver al libro</a>
          </div>
        } @else if (!data()) {
          <div class="flex h-full items-center justify-center p-6" role="status" aria-live="polite">
            <p class="text-sm text-slate-500">Descargando el libro… {{ progress() }}</p>
          </div>
        } @else {
          <!-- Página vertical centrada (nunca a todo el ancho) con una flecha a cada lado -->
          <div class="mx-auto flex h-full w-full max-w-[54rem] items-stretch justify-center sm:gap-3 sm:px-4 sm:pb-1 sm:pt-4">
            <button
              type="button"
              class="page-arrow hidden sm:flex"
              (click)="turnPage(-1)"
              [disabled]="!canTurnPage(-1)"
              aria-label="Página anterior"
            >
              <app-icon name="chevron-left" [size]="18" />
            </button>

            <div
              class="flex min-w-0 max-w-[46rem] flex-1 flex-col overflow-hidden bg-white dark:bg-[#1d2318]
                     sm:rounded-xl sm:border sm:border-slate-200 sm:shadow-sm dark:sm:border-slate-800"
            >
              <div class="min-h-0 flex-1">
                @if (book()?.ebookFormat === 'PDF') {
                  <app-pdf-reader
                    #pdfReader
                    [data]="data()!"
                    [mode]="mode()"
                    [zoom]="zoom()"
                    [(page)]="page"
                    (totalPages)="onPdfTotal($event)"
                    (outlineLoaded)="pdfChapters.set($event)"
                    (wordSelected)="lookupWord($event)"
                    (textAvailable)="pdfHasText.set($event)"
                    (zoneTap)="onZoneTap($event)"
                  />
                } @else if (book()?.ebookFormat === 'EPUB') {
                  <app-epub-reader
                    #epubReader
                    [data]="data()!"
                    [initialLocation]="initialEpubLocation()"
                    [dark]="theme.darkMode()"
                    [fontSize]="fontSize()"
                    (wordSelected)="lookupWord($event)"
                    (searchRequested)="openPanel('search')"
                    (escapePressed)="onEscape()"
                    (zoneTap)="onZoneTap($event)"
                    (locationChange)="onLocation($event)"
                    (chapterChange)="chapter.set($event)"
                    (tocLoaded)="toc.set($event)"
                    (progressChange)="onEpubProgress($event)"
                    [cacheKey]="id()"
                    [bookPages]="book()?.pages ?? null"
                  />
                }
              </div>
              <!-- Número de página al pie de la hoja, como en un libro -->
              @if (viewport.phone()) {
                <button
                  type="button"
                  class="touch-target h-8 shrink-0 text-xs tabular-nums text-slate-400 dark:text-slate-500"
                  (click)="toggleChrome()"
                  [attr.aria-expanded]="chromeVisible()"
                  [attr.aria-label]="'Controles del lector. ' + phonePageLabel()"
                >
                  {{ phonePageLabel() }}
                </button>
              } @else {
                <p class="h-8 shrink-0 text-center text-xs tabular-nums leading-8 text-slate-400 dark:text-slate-500" aria-live="polite">
                  {{ pageLabel() }}
                </p>
              }
            </div>

            <button
              type="button"
              class="page-arrow hidden sm:flex"
              (click)="turnPage(1)"
              [disabled]="!canTurnPage(1)"
              aria-label="Página siguiente"
            >
              <app-icon name="chevron-right" [size]="18" />
            </button>
          </div>

          @if (exploring()) {
            <app-explore-bar (back)="backToWhereIWas()" (stay)="keepReadingHere()" />
          } @else {
            @switch (notice()) {
              @case ('started') {
                <app-reader-notice
                  message="Lo marcamos como «Leyendo»."
                  actionLabel="Deshacer"
                  (action)="undoStart()"
                  (dismissed)="notice.set(null)"
                />
              }
              @case ('end') {
                <app-reader-notice
                  message="Llegaste al final."
                  actionLabel="Marcar como terminado"
                  (action)="markFinished()"
                  (dismissed)="notice.set(null)"
                />
              }
            }
          }
        }
      </div>

      @if (data() && !error()) {
        <!-- Panel lateral con pestañas. Siempre montado: la búsqueda y el diccionario no pierden lo que
             llevan al cerrarlo. Desde lg el libro cede ancho al panel; en pantallas chicas se superpone -->
        <div id="reader-panel" [class]="panelWrapperClass()">
          <app-reader-panel [tabs]="tabs()" [active]="activeTab()" (selected)="selectTab($event)" (closed)="closePanel()">
            @if (hasToc()) {
              <div role="tabpanel" id="reader-tabpanel-toc" aria-labelledby="reader-tab-toc" class="h-full" [class.hidden]="activeTab() !== 'toc'">
                <app-reader-toc [items]="tocItems()" [current]="currentTocIndex()" (chosen)="goToTocItem($event)" />
              </div>
            }
            <div role="tabpanel" id="reader-tabpanel-search" aria-labelledby="reader-tab-search" class="h-full" [class.hidden]="activeTab() !== 'search'">
              <app-reader-search
                [searcher]="searcher()"
                [unit]="isPdf() ? 'páginas' : 'secciones'"
                [noTextHint]="isPdf() ? 'parece un PDF escaneado' : ''"
                (hitSelected)="onHit($event)"
                (escape)="closePanel()"
              />
            </div>
            <div role="tabpanel" id="reader-tabpanel-dictionary" aria-labelledby="reader-tab-dictionary" class="h-full" [class.hidden]="activeTab() !== 'dictionary'">
              <app-dictionary-panel
                [request]="dictRequest()"
                [canSelect]="canSelectText()"
                [scanned]="pdfScanned()"
                (closed)="closePanel()"
              />
            </div>
          </app-reader-panel>
        </div>
      }
      </div>

      <!-- Pie de progreso: lo que queda del capítulo, barra y porcentaje en una sola línea -->
      @if (viewport.phone() && data() && !error() && chromeVisible()) {
        <app-reader-phone-controls
          class="absolute inset-x-0 bottom-0 z-30"
          [chapterLeft]="chapterLeftLabel()"
          [percent]="progressPercent()"
          [canPrev]="canTurnPage(-1)"
          [canNext]="canTurnPage(1)"
          [hasToc]="hasToc()"
          [isPdf]="isPdf()"
          [size]="isPdf() ? zoomPercent() : fontSize()"
          [dark]="theme.darkMode()"
          (turn)="turnPage($event)"
          (resize)="isPdf() ? zoomBy($event * 0.2) : fontBy($event * 10)"
          (toc)="openPanel('toc')"
          (dictionary)="openPanel('dictionary')"
          (themeToggle)="theme.toggle()"
        />
      }

      @if (!viewport.phone() && data() && !error()) {
        <footer class="px-4 py-2 text-xs text-slate-500 dark:text-slate-400" aria-live="polite">
          <div class="mx-auto flex w-full max-w-[46rem] items-center gap-3">
            <span class="min-w-0 truncate">{{ chapterLeftLabel() }}</span>
            <div class="h-1 min-w-10 flex-1 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700" aria-hidden="true">
              <div class="h-full rounded-full bg-primary-500 transition-[width] duration-300" [style.width.%]="progressPercent() ?? 0"></div>
            </div>
            <span class="w-10 shrink-0 text-right tabular-nums">{{ progressPercent() !== null ? progressPercent() + ' %' : '' }}</span>
          </div>
        </footer>
      }
    </div>
  `
})
export class ReaderPage {
  private readonly bookService = inject(BookService);
  private readonly ebookService = inject(EbookService);
  private readonly ebookCache = inject(EbookCacheService);
  private readonly router = inject(Router);
  private readonly toast = inject(ToastService);
  private readonly seo = inject(SeoService);
  private readonly sessionTimeout = inject(SessionTimeoutService);
  private readonly sync = inject(ReadingSyncService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly theme = inject(ThemeService);

  readonly id = input.required<string>();

  protected readonly book = signal<Book | null>(null);
  protected readonly data = signal<ArrayBuffer | null>(null);
  protected readonly error = signal<string | null>(null);
  protected readonly progress = signal('');
  protected readonly downloading = signal(false);

  // PDF
  protected readonly page = signal(1);
  protected readonly totalPages = signal(0);
  protected readonly zoom = signal(1);
  protected readonly mode = signal<'page' | 'scroll'>('page');

  // EPUB
  protected readonly fontSize = signal(100);
  protected readonly chapter = signal<string | null>(null);
  protected readonly toc = signal<EpubTocItem[]>([]);
  protected readonly epub = viewChild<EpubReaderComponent>('epubReader');
  protected readonly pdf = viewChild<PdfReaderComponent>('pdfReader');

  protected readonly isPdf = computed(() => this.book()?.ebookFormat === 'PDF');

  // Panel lateral: índice, búsqueda y diccionario
  /** La pestaña abierta; null con el panel cerrado. */
  protected readonly panel = signal<PanelTab | null>(null);
  /** La última pestaña que se vio: al volver a abrir el panel sigue en ella. */
  private readonly lastTab = signal<PanelTab>('search');
  protected readonly activeTab = computed(() => this.panel() ?? this.lastTab());
  protected readonly moreOpen = signal(false);

  // Teléfono: mientras se lee no hay barras; se piden tocando el centro de la página
  protected readonly viewport = inject(ViewportService);
  private readonly chromeOpen = signal(false);
  /** En escritorio siempre; en el teléfono si se pidieron, o si no hay libro que tocar todavía. */
  protected readonly chromeVisible = computed(
    () => !this.viewport.phone() || !this.data() || !!this.error() || (this.chromeOpen() && !this.panel())
  );
  protected readonly zoomPercent = computed(() => Math.round(this.zoom() * 100));
  private readonly searchTab = viewChild(ReaderSearchComponent);
  private readonly dictionaryTab = viewChild(DictionaryPanelComponent);
  private readonly injector = inject(Injector);

  /** Un PDF sin índice no tiene pestaña de índice; un EPUB siempre (dice que no trae). */
  protected readonly hasToc = computed(() => !this.isPdf() || this.pdfChapters().length > 0);
  protected readonly tabs = computed<PanelTab[]>(() => (this.hasToc() ? ['toc', 'search', 'dictionary'] : ['search', 'dictionary']));
  /** Quien recorre el libro para buscar: el visor del formato abierto. */
  protected readonly searcher = computed<BookSearcher | null>(() => (this.isPdf() ? this.pdf() : this.epub()) ?? null);
  /** Con el panel cerrado no ocupa sitio; desde lg el libro cede ancho y en pantallas chicas se superpone. */
  protected readonly panelWrapperClass = computed(() =>
    this.panel()
      ? 'absolute inset-y-0 right-0 z-20 w-80 max-w-[90vw] shadow-lg lg:static lg:z-auto lg:w-[22rem] lg:max-w-none lg:shrink-0 lg:shadow-none'
      : 'hidden'
  );
  /** Si el PDF tiene texto: null hasta que se mira, falso si es solo imagen (escaneado). */
  protected readonly pdfHasText = signal<boolean | null>(null);
  protected readonly pdfScanned = computed(() => this.isPdf() && this.pdfHasText() === false);
  /** En un EPUB siempre se puede seleccionar; en un PDF, si tiene texto. */
  protected readonly canSelectText = computed(() => !this.isPdf() || this.pdfHasText() !== false);

  protected readonly tocItems = computed<ReaderTocItem[]>(() =>
    this.isPdf()
      ? this.pdfChapters().map((chapter) => ({ label: chapter.title, level: 0, key: chapter.page }))
      : this.toc().map((item) => ({ label: item.label, level: item.level, key: item.href }))
  );
  /** La entrada del capítulo abierto: en un PDF, la última que empieza en la página actual o antes. */
  protected readonly currentTocIndex = computed(() => {
    if (this.isPdf()) {
      const page = this.page();
      return this.pdfChapters().reduce((current, chapter, index) => (chapter.page <= page ? index : current), -1);
    }
    const label = this.chapter();
    return label ? this.toc().findIndex((item) => item.label === label) : -1;
  });

  // Progreso (pie estilo Apple Books)
  protected readonly pdfChapters = signal<PdfChapter[]>([]);
  protected readonly epubProgress = signal<ReadingProgress | null>(null);

  /** Porcentaje leído: páginas reales (PDF) o localizaciones (EPUB). */
  protected readonly progressPercent = computed(() => {
    if (this.isPdf()) {
      const total = this.totalPages();
      return total ? Math.round((this.page() / total) * 100) : null;
    }
    return this.epubProgress()?.percentage ?? null;
  });

  protected readonly pageLabel = computed(() => {
    if (this.isPdf()) {
      return this.totalPages() ? `Página ${this.page()} de ${this.totalPages()}` : '';
    }
    const p = this.epubProgress();
    return p?.page && p.totalPages ? `Página ${p.page} de ${p.totalPages}` : 'Calculando páginas…';
  });

  /** La línea al pie en el teléfono: "210 de 1337 · 15 %". */
  protected readonly phonePageLabel = computed(() => {
    const percent = this.progressPercent();
    const label = this.pageLabel().replace('Página ', '');
    return percent === null ? label : `${label} · ${percent} %`;
  });

  /** "Quedan N páginas en este capítulo" (o el final del libro si no hay capítulos). */
  protected readonly chapterLeftLabel = computed(() => {
    let left: number | null = null;
    if (this.isPdf()) {
      const chapters = this.pdfChapters();
      const total = this.totalPages();
      if (!total) return '';
      const page = this.page();
      const next = chapters.find((c) => c.page > page);
      const end = next ? next.page - 1 : total; // última página del capítulo actual
      left = chapters.length ? end - page : total - page;
      if (!chapters.length) return left > 0 ? `Quedan ${left} páginas para terminar` : 'Última página';
    } else {
      const p = this.epubProgress();
      if (!p?.chapterTotal) return '';
      left = p.chapterTotal - (p.chapterPage ?? p.chapterTotal);
    }
    if (left <= 0) return 'Última página del capítulo';
    return left === 1 ? 'Queda 1 página en este capítulo' : `Quedan ${left} páginas en este capítulo`;
  });

  /** Guardado de progreso con debounce para no saturar la API. */
  private readonly progressUpdates = new Subject<void>();
  /** Última posición a la que se llegó leyendo; null mientras no haya movimiento. */
  private latest: ReadingPosition | null = null;
  private saved: ReadingPosition | null = null;
  /** Página con la que se abrió el PDF: abrir un libro no es avanzar. */
  private openedPage = 1;
  private destroyed = false;
  protected readonly initialEpubLocation = signal<string | null>(null);

  // Tramos leídos y avisos
  private readonly tracker = new ReadingTracker();
  protected readonly notice = signal<'started' | 'end' | null>(null);
  /** Número de lectura anotado en el dispositivo, por si se abre sin conexión. */
  private deviceRead: number | undefined;
  private startRequested = false;
  private endSuggested = false;
  private sendTimer: ReturnType<typeof setInterval> | undefined;

  constructor() {
    this.progressUpdates
      .pipe(debounceTime(SAVE_DEBOUNCE_MS), takeUntilDestroyed())
      .subscribe(() => this.flush());

    // Página actual del PDF → sesión de lectura (con debounce) y tramo en pantalla
    effect(() => {
      const page = this.page();
      const total = this.totalPages();
      if (this.isPdf() && total > 0) {
        untracked(() => {
          if (this.exploring()) {
            // Ir a un resultado no es avanzar; cualquier otra página sí: se sigue leyendo desde ahí
            if (page === this.exploreTarget) return;
            this.leaveExploring();
          }
          this.onPdfPage(page);
          this.onScreen({ from: (page - 1) / total, to: page / total }, page === total);
        });
      }
    });

    const zone = inject(NgZone);
    // Solo en navegador: descarga y visores dependen del DOM
    afterNextRender(() => {
      void this.load();
      // Fuera de Angular para no retrasar la estabilidad de la app
      zone.runOutsideAngular(() => {
        this.sendTimer = setInterval(() => zone.run(() => this.onReadingTick()), SEND_READING_MS);
      });
    });

    this.destroyRef.onDestroy(() => {
      this.destroyed = true;
      clearInterval(this.sendTimer);
      this.saveAll();
    });
  }

  onKeydown(event: KeyboardEvent): void {
    // Ctrl+F busca dentro del libro, no en la página del navegador (también dentro del marco del EPUB)
    if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === 'f') {
      if (this.data() && !this.error()) {
        event.preventDefault();
        this.openPanel('search');
      }
      return;
    }
    const target = event.target as HTMLElement | null;
    if (target && ['INPUT', 'TEXTAREA'].includes(target.tagName)) return;
    if (event.key === 'Escape') {
      this.onEscape();
      return;
    }
    if (this.isPdf()) {
      if (event.key === 'ArrowRight' || event.key === 'PageDown') this.goToPage(this.page() + 1);
      if (event.key === 'ArrowLeft' || event.key === 'PageUp') this.goToPage(this.page() - 1);
    } else {
      if (event.key === 'ArrowRight') this.epub()?.next();
      if (event.key === 'ArrowLeft') this.epub()?.prev();
    }
  }

  protected toggleChrome(): void {
    this.chromeOpen.update((open) => !open);
  }

  /** Toque en la página, en el teléfono: los costados pasan de página y el centro muestra los controles. */
  protected onZoneTap(zone: TapZone): void {
    if (!this.viewport.phone()) return;
    if (this.panel()) {
      this.closePanel();
    } else if (this.chromeOpen()) {
      this.chromeOpen.set(false);
      this.moreOpen.set(false);
    } else if (zone === 'center') {
      this.chromeOpen.set(true);
    } else {
      this.turnPage(zone === 'next' ? 1 : -1);
    }
  }

  /** Escape: primero se cierra lo que está abierto (el menú, el panel) y, si no hay nada, se sale del lector. */
  protected onEscape(): void {
    if (this.moreOpen()) {
      this.moreOpen.set(false);
    } else if (this.panel()) {
      this.closePanel();
    } else {
      void this.router.navigate(['/books', this.id()]);
    }
  }

  // --- panel lateral ---

  protected panelButtonClass(tab: PanelTab): string {
    return this.panel() === tab
      ? 'icon-btn bg-primary-100 text-primary-700 dark:bg-primary-900/40 dark:text-primary-300'
      : 'icon-btn';
  }

  /** Abre el panel en una pestaña y deja el cursor donde se va a escribir. */
  protected openPanel(tab: PanelTab, focus = true): void {
    this.moreOpen.set(false);
    this.chromeOpen.set(false);
    this.panel.set(tab);
    this.lastTab.set(tab);
    if (!focus) return;
    // El panel se muestra en el próximo ciclo: el foco a un elemento oculto no llegaría
    afterNextRender(
      () => {
        if (tab === 'search') this.searchTab()?.focus();
        else if (tab === 'dictionary') this.dictionaryTab()?.focus();
      },
      { injector: this.injector }
    );
  }

  /** El botón de la barra: abre la pestaña o, si ya está a la vista, cierra el panel. */
  protected togglePanel(tab: PanelTab): void {
    if (this.panel() === tab) this.closePanel();
    else this.openPanel(tab);
  }

  protected selectTab(tab: PanelTab): void {
    this.openPanel(tab, false);
  }

  protected closePanel(): void {
    this.panel.set(null);
  }

  /** Pantallas donde el panel se superpone al libro en lugar de quitarle ancho. */
  private isCompactLayout(): boolean {
    return typeof window !== 'undefined' && !window.matchMedia('(min-width: 1024px)').matches;
  }

  // --- diccionario ---

  protected readonly dictRequest = signal<DictionaryRequest | null>(null);
  private dictSeq = 0;

  /** Palabra seleccionada en el libro: abre el diccionario y la busca. */
  protected lookupWord(word: string): void {
    this.dictRequest.set({ word, id: ++this.dictSeq });
    this.openPanel('dictionary', false);
  }

  // --- buscar en el libro y modo exploración ---

  /**
   * Mientras se miran resultados no se guarda la posición ni cuenta como lectura: se sigue leyendo
   * (pasando de página) o se vuelve a donde se estaba.
   */
  protected readonly exploring = signal(false);
  private returnPoint: ReaderPoint | null = null;
  /** La página de PDF a la que se saltó: llegar a ella no es moverse. */
  private exploreTarget: number | null = null;

  protected async onHit(hit: SearchHit): Promise<void> {
    const searcher = this.searcher();
    if (!searcher) return;
    if (!this.exploring()) {
      this.returnPoint = searcher.point();
      this.exploring.set(true);
    }
    // Lo que estaba a la vista deja de contar apenas se salta
    this.tracker.show(null);
    if (typeof hit.target === 'object') this.exploreTarget = hit.target.page;
    await searcher.open(hit);
    // Con el panel encima del libro hay que apartarlo para ver el resultado
    if (this.isCompactLayout()) this.closePanel();
  }

  protected async backToWhereIWas(): Promise<void> {
    const point = this.returnPoint;
    const searcher = this.searcher();
    if (point && searcher) {
      if ('page' in point) this.exploreTarget = point.page;
      await searcher.returnTo(point);
    }
    this.leaveExploring();
    this.resumeTracking();
  }

  /** El resultado pasa a ser la lectura: se guarda como posición y se empieza a contar. */
  protected keepReadingHere(): void {
    this.leaveExploring();
    if (this.isPdf()) {
      this.track({ currentPage: this.page() });
    } else {
      const point = this.searcher()?.point();
      if (point && 'cfi' in point) this.track({ ebookLocation: point.cfi });
    }
    this.resumeTracking();
  }

  private leaveExploring(): void {
    this.exploring.set(false);
    this.returnPoint = null;
    this.exploreTarget = null;
  }

  /** Vuelve a contar lo que está a la vista, sin esperar a que cambie. */
  private resumeTracking(): void {
    if (this.isPdf()) {
      const page = this.page();
      const total = this.totalPages();
      if (total > 0) this.onScreen({ from: (page - 1) / total, to: page / total }, page === total);
      return;
    }
    const progress = this.epubProgress();
    if (progress) this.onScreen(progress.span ?? null, progress.atEnd ?? false);
  }

  /** Pasa página hacia atrás (−1) o hacia delante (+1) en cualquiera de los dos formatos. */
  protected turnPage(direction: 1 | -1): void {
    if (this.isPdf()) {
      this.goToPage(this.page() + direction);
    } else if (direction > 0) {
      this.epub()?.next();
    } else {
      this.epub()?.prev();
    }
  }

  /** En PDF se conocen los extremos; en EPUB es el propio libro quien se detiene. */
  protected canTurnPage(direction: 1 | -1): boolean {
    if (!this.isPdf()) return true;
    return direction > 0 ? this.page() < this.totalPages() : this.page() > 1;
  }

  // --- PDF ---

  goToPage(target: number): void {
    const total = this.totalPages();
    if (!total) return;
    const next = Math.min(Math.max(1, target), total);
    if (next !== this.page()) {
      this.page.set(next);
    }
  }

  onPageInput(event: Event): void {
    this.goToPage(Number((event.target as HTMLInputElement).value));
  }

  zoomBy(delta: number): void {
    this.zoom.set(Math.round(Math.min(3, Math.max(0.6, this.zoom() + delta)) * 10) / 10);
  }

  toggleMode(): void {
    this.mode.set(this.mode() === 'page' ? 'scroll' : 'page');
  }

  // --- EPUB ---

  fontBy(delta: number): void {
    this.fontSize.set(Math.min(200, Math.max(70, this.fontSize() + delta)));
  }

  onLocation(cfi: string): void {
    // Pasar página dentro del iframe del libro también es usar la app
    this.sessionTimeout.markActivity();
    // Solo llega aquí lo que hizo quien lee, no un salto a un resultado: se sigue leyendo desde ahí
    if (this.exploring()) this.leaveExploring();
    this.track({ ebookLocation: cfi });
  }

  /** Abre una entrada del índice. En pantallas chicas el panel tapa el libro: se aparta. */
  protected goToTocItem(item: ReaderTocItem): void {
    if (this.isCompactLayout()) this.closePanel();
    if (typeof item.key === 'number') {
      this.goToPage(item.key);
      return;
    }
    void this.epub()?.goTo(item.key).then((opened) => {
      if (!opened) this.toast.error('No se pudo abrir ese capítulo');
    });
  }

  download(): void {
    const current = this.book();
    if (!current) return;
    this.downloading.set(true);
    const fallback = `${current.title}.${(current.ebookFormat ?? 'pdf').toLowerCase()}`;
    this.ebookService.download(current.id, fallback).subscribe({
      next: () => this.downloading.set(false),
      error: () => {
        this.downloading.set(false);
        this.toast.error('No se pudo descargar el archivo');
      }
    });
  }

  // --- carga y progreso ---

  private async load(): Promise<void> {
    const bookId = Number(this.id());
    // Primero lo que quedó pendiente, para que el servidor conteste con la posición al día
    await Promise.race([this.sync.flush(), new Promise((resolve) => setTimeout(resolve, FLUSH_WAIT_MS))]);
    if (this.destroyed) return; // salió del lector mientras se esperaba
    this.bookService.get(bookId).subscribe({
      next: (book) => {
        this.book.set(book);
        this.seo.apply({ title: `Leyendo: ${book.title} — MyLibrary`, path: `/books/${book.id}/read` });
        if (!book.ebookFormat) {
          this.error.set('Este libro no tiene ningún archivo para leer');
          return;
        }
        this.restorePosition(book);
        void this.openFile(book);
      },
      error: (error: HttpErrorResponse) => {
        if (isUnreachable(error)) {
          // Sin conexión: si el libro está guardado en el dispositivo, se abre igualmente
          void this.openFromCacheOnly(bookId);
        } else {
          this.error.set(error.status === 404 ? 'No encontramos este libro' : 'No se pudo cargar el libro');
        }
      }
    });
  }

  /** Primero la copia local (offline); si no existe, el servidor. */
  private async openFile(book: Book): Promise<void> {
    const cached = await this.ebookCache.get(book.id).catch(() => null);
    if (cached && cached.format === book.ebookFormat) {
      this.data.set(await cached.blob.arrayBuffer());
      return;
    }
    this.progress.set(book.ebookSize ? `(${formatBytes(book.ebookSize)})` : '');
    this.ebookService.fetchBlob(book.id).subscribe({
      next: async (blob) => this.data.set(await blob.arrayBuffer()),
      error: () => this.error.set('No se pudo descargar el archivo del libro')
    });
  }

  private async openFromCacheOnly(bookId: number): Promise<void> {
    const cached = await this.ebookCache.get(bookId).catch(() => null);
    if (!cached) {
      this.error.set('No se pudo cargar el libro. Si estás sin conexión, solo puedes leer los guardados en el dispositivo');
      return;
    }
    const book: Book = {
      id: cached.bookId,
      title: cached.title,
      author: cached.author,
      ebookFormat: cached.format,
      ebookSize: cached.size,
      isbn: null, pages: null, categories: [], sagaId: null, sagaName: null, sagaOrder: null,
      type: 'DIGITAL', imageUrl: null, imagePath: null, description: null,
      createdAt: '', updatedAt: '', session: null
    };
    this.book.set(book);
    this.seo.apply({ title: `Leyendo: ${book.title} — MyLibrary`, path: `/books/${book.id}/read` });
    this.restorePosition(book);
    this.data.set(await cached.blob.arrayBuffer());
  }

  /** La posición más reciente entre la del servidor y la de este dispositivo. */
  private restorePosition(book: Book): void {
    const local = this.sync.localPosition(book.id);
    this.deviceRead = local?.read;
    const position = choosePosition(book.session, local);
    if (book.ebookFormat === 'PDF') {
      this.openedPage = position.currentPage || 1;
      this.page.set(this.openedPage);
    } else {
      this.initialEpubLocation.set(position.ebookLocation ?? null);
    }
  }

  /** La página guardada puede no existir si el archivo se reemplazó por uno más corto. */
  protected onPdfTotal(total: number): void {
    this.totalPages.set(total);
    if (this.page() <= total) return;
    this.openedPage = total;
    this.page.set(total);
  }

  private onPdfPage(page: number): void {
    // Mientras siga en la página con la que se abrió no hay nada que guardar: si se
    // guardara, podría pisar un avance más nuevo hecho en otro dispositivo
    if (this.latest === null && page === this.openedPage) return;
    this.track({ currentPage: page });
  }

  private track(position: ReadingPosition): void {
    this.latest = position;
    this.progressUpdates.next();
  }

  protected onVisibilityChange(): void {
    if (document.visibilityState === 'hidden') {
      this.tracker.pause();
      this.saveAll();
    } else {
      this.tracker.resume();
    }
  }

  /** Guarda ya la posición y los tramos leídos. */
  protected saveAll(): void {
    this.flush();
    this.sendReading();
  }

  /** Guarda ya la última posición: tras la pausa, al salir o al ocultar la pestaña. */
  protected flush(): void {
    const current = this.book();
    const position = this.latest;
    if (!current || !position || this.isSaved(position)) return;
    this.saved = position;
    const progress = this.shownProgress();
    const readNumber = this.readNumber();
    void this.sync.save(current.id, {
      ...position,
      ...(progress === null ? {} : { progress }),
      ...(readNumber === undefined ? {} : { readNumber })
    });
  }

  private isSaved(position: ReadingPosition): boolean {
    return (
      this.saved?.currentPage === position.currentPage && this.saved?.ebookLocation === position.ebookLocation
    );
  }

  // --- tramos leídos y estado del libro ---

  onEpubProgress(progress: ReadingProgress): void {
    this.epubProgress.set(progress);
    this.onScreen(progress.span ?? null, progress.atEnd ?? false);
  }

  private onScreen(span: Span | null, atEnd: boolean): void {
    if (this.exploring()) {
      // Mirar un resultado no cuenta como lectura ni sugiere terminar el libro
      this.tracker.show(null);
      return;
    }
    this.tracker.show(span);
    this.startReadingIfPending();
    if (atEnd) this.suggestFinishing();
  }

  /** Avance (0 a 1) de lo que se está viendo, si se conoce. */
  private shownProgress(): number | null {
    if (this.isPdf()) {
      const total = this.totalPages();
      return total ? this.page() / total : null;
    }
    const progress = this.epubProgress();
    if (progress?.atEnd) return 1;
    return progress?.percentage == null ? null : progress.percentage / 100;
  }

  private readNumber(): number | undefined {
    return this.book()?.session?.readNumber ?? this.deviceRead;
  }

  /** Cada minuto con el libro abierto. */
  private onReadingTick(): void {
    this.sendReading();
    this.startReadingIfPending();
  }

  /** Encola lo leído: cada minuto, al salir y al ocultar la pestaña. */
  private sendReading(): void {
    const current = this.book();
    if (!current) return;
    const stretches = this.tracker.drain();
    if (stretches.length === 0) return;
    const readNumber = this.readNumber();
    const sourcePages = (this.isPdf() ? this.totalPages() : this.epubProgress()?.estimatedPages) || undefined;
    void this.sync.recordReading(
      stretches.map((stretch) => ({
        clientId: newId(),
        bookId: current.id,
        readNumber,
        day: stretch.day,
        from: stretch.from,
        to: stretch.to,
        source: 'READER' as const,
        sourcePages
      }))
    );
  }

  /**
   * Leer un libro pendiente lo pasa a Leyendo; se puede deshacer. Solo mientras
   * sigue abierto: asomarse a la primera página y salir no cambia el estado.
   */
  private startReadingIfPending(): void {
    const current = this.book();
    if (this.startRequested || current?.session?.status !== 'PENDING' || !this.tracker.hasRead) return;
    this.startRequested = true;
    this.bookService.updateSession(current.id, { status: 'READING', localDate: localDay() }).subscribe({
      next: (session) => {
        this.adoptSession(session);
        // El aviso de final, si ya se ve, tiene prioridad
        if (this.notice() === null) this.notice.set('started');
      },
      error: (error: unknown) => {
        // Sin conexión se vuelve a intentar más adelante
        if (isUnreachable(error)) this.startRequested = false;
      }
    });
  }

  protected undoStart(): void {
    this.changeStatus('PENDING', 'No se pudo deshacer');
  }

  protected markFinished(): void {
    this.sendReading();
    this.changeStatus('FINISHED', 'No se pudo marcar como terminado', 'Marcado como terminado');
  }

  private suggestFinishing(): void {
    const status = this.book()?.session?.status;
    if (this.endSuggested || !status || status === 'FINISHED') return;
    this.endSuggested = true;
    this.notice.set('end');
  }

  private changeStatus(status: ReadingStatus, failure: string, success?: string): void {
    const current = this.book();
    if (!current) return;
    this.notice.set(null);
    this.bookService.updateSession(current.id, { status, localDate: localDay() }).subscribe({
      next: (session) => {
        this.adoptSession(session);
        if (success) this.toast.success(success);
      },
      error: () => this.toast.error(failure)
    });
  }

  private adoptSession(session: ReadingSession): void {
    this.book.update((book) => book && { ...book, session });
  }
}
