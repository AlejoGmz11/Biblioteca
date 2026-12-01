import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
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
import { DictionaryPanelComponent, DictionaryRequest } from './dictionary-panel.component';
import { EpubReaderComponent, EpubTocItem, ReadingProgress } from './epub-reader.component';
import { PdfChapter, PdfReaderComponent } from './pdf-reader.component';
import { ReaderNoticeComponent } from './reader-notice.component';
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
    PdfReaderComponent,
    EpubReaderComponent,
    DictionaryPanelComponent,
    ReaderNoticeComponent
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
          <!-- En pantallas chicas no hay sitio para las flechas laterales: van aquí -->
          <div class="flex items-center sm:hidden" aria-label="Navegación">
            <button type="button" class="icon-btn" (click)="turnPage(-1)" aria-label="Página anterior">
              <app-icon name="chevron-left" [size]="16" />
            </button>
            <button type="button" class="icon-btn" (click)="turnPage(1)" aria-label="Página siguiente">
              <app-icon name="chevron-right" [size]="16" />
            </button>
          </div>
          <div class="control-pill !hidden sm:!flex" aria-label="Tamaño de letra">
            <button type="button" class="icon-btn" (click)="fontBy(-10)" [disabled]="fontSize() <= 70" aria-label="Letra más pequeña">
              <app-icon name="minus" [size]="16" />
            </button>
            <span class="w-11 text-center text-xs tabular-nums text-slate-600 dark:text-slate-300">{{ fontSize() }} %</span>
            <button type="button" class="icon-btn" (click)="fontBy(10)" [disabled]="fontSize() >= 200" aria-label="Letra más grande">
              <app-icon name="plus" [size]="16" />
            </button>
          </div>
          <button
            type="button"
            class="icon-btn"
            (click)="tocOpen.set(!tocOpen())"
            [attr.aria-expanded]="tocOpen()"
            aria-controls="reader-toc"
            aria-label="Índice"
          >
            <app-icon name="list" [size]="16" />
          </button>
        }

        <button
          type="button"
          [class]="dictOpen() ? 'icon-btn bg-primary-100 text-primary-700 dark:bg-primary-900/40 dark:text-primary-300' : 'icon-btn'"
          (click)="toggleDictionary()"
          [attr.aria-pressed]="dictOpen()"
          aria-controls="reader-dictionary"
          aria-label="Diccionario"
          title="Diccionario"
        >
          <app-icon name="book-open" [size]="16" />
        </button>
        <button
          type="button"
          class="icon-btn"
          (click)="theme.toggle()"
          [attr.aria-label]="theme.darkMode() ? 'Activar modo claro' : 'Activar modo oscuro'"
        >
          <app-icon [name]="theme.darkMode() ? 'sun' : 'moon'" [size]="16" />
        </button>
        <button type="button" class="icon-btn" (click)="download()" [disabled]="downloading()" aria-label="Descargar archivo">
          <app-icon name="download" [size]="16" />
        </button>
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
                    [data]="data()!"
                    [mode]="mode()"
                    [zoom]="zoom()"
                    [(page)]="page"
                    (totalPages)="totalPages.set($event)"
                    (outlineLoaded)="pdfChapters.set($event)"
                  />
                } @else if (book()?.ebookFormat === 'EPUB') {
                  <app-epub-reader
                    #epubReader
                    [data]="data()!"
                    [initialLocation]="initialEpubLocation()"
                    [dark]="theme.darkMode()"
                    [fontSize]="fontSize()"
                    (wordSelected)="lookupWord($event)"
                    (locationChange)="onLocation($event)"
                    (chapterChange)="chapter.set($event)"
                    (tocLoaded)="toc.set($event)"
                    (progressChange)="onEpubProgress($event)"
                    [cacheKey]="id()"
                  />
                }
              </div>
              <!-- Número de página al pie de la hoja, como en un libro -->
              <p class="h-8 shrink-0 text-center text-xs tabular-nums leading-8 text-slate-400 dark:text-slate-500" aria-live="polite">
                {{ pageLabel() }}
              </p>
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

          <!-- Índice EPUB -->
          @if (tocOpen()) {
            <nav
              id="reader-toc"
              aria-label="Índice del libro"
              class="absolute inset-y-0 left-0 z-10 w-72 max-w-[85vw] overflow-y-auto border-r border-slate-200 bg-white p-3 shadow-lg dark:border-slate-800 dark:bg-slate-900"
            >
              <div class="mb-2 flex items-center justify-between pl-2">
                <p class="text-xs font-semibold uppercase tracking-[0.14em] text-slate-500 dark:text-slate-400">Índice</p>
                <button type="button" class="icon-btn !h-8 !w-8" (click)="tocOpen.set(false)" aria-label="Cerrar índice">
                  <app-icon name="x-mark" [size]="14" />
                </button>
              </div>
              @if (toc().length === 0) {
                <p class="px-2 text-xs text-slate-500 dark:text-slate-400">Este libro no incluye índice.</p>
              }
              <ul class="space-y-0.5" role="list">
                @for (item of toc(); track $index) {
                  <li>
                    <button
                      type="button"
                      [class]="tocItemClass(item)"
                      [attr.aria-current]="item.label === chapter() ? 'true' : null"
                      [style.padding-left.rem]="0.5 + item.level * 0.75"
                      (click)="goToChapter(item)"
                    >
                      {{ item.label }}
                    </button>
                  </li>
                }
              </ul>
            </nav>
          }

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
      </div>

      @if (dictOpen() && data() && !error()) {
        <!-- Desde lg el libro cede ancho al panel; en pantallas chicas el panel se superpone -->
        <app-dictionary-panel
          id="reader-dictionary"
          class="absolute inset-y-0 right-0 z-20 w-80 max-w-[90vw] shadow-lg lg:static lg:z-auto lg:w-[22rem] lg:max-w-none lg:shrink-0 lg:shadow-none"
          [request]="dictRequest()"
          [canSelect]="book()?.ebookFormat === 'EPUB'"
          (closed)="closeDictionary()"
        />
      }
      </div>

      <!-- Pie de progreso: lo que queda del capítulo, barra y porcentaje en una sola línea -->
      @if (data() && !error()) {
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
  protected readonly tocOpen = signal(false);
  protected readonly epub = viewChild<EpubReaderComponent>('epubReader');

  protected readonly isPdf = computed(() => this.book()?.ebookFormat === 'PDF');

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
    const target = event.target as HTMLElement | null;
    if (target && ['INPUT', 'TEXTAREA'].includes(target.tagName)) return;
    if (event.key === 'Escape') {
      if (this.dictOpen()) {
        this.closeDictionary();
      } else if (this.tocOpen()) {
        this.tocOpen.set(false);
      } else {
        void this.router.navigate(['/books', this.id()]);
      }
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

  // --- diccionario ---

  protected readonly dictOpen = signal(false);
  protected readonly dictRequest = signal<DictionaryRequest | null>(null);
  private dictSeq = 0;

  /** Palabra seleccionada en el libro: abre el panel y la busca. */
  protected lookupWord(word: string): void {
    this.dictRequest.set({ word, id: ++this.dictSeq });
    this.dictOpen.set(true);
  }

  protected toggleDictionary(): void {
    if (this.dictOpen()) {
      this.closeDictionary();
    } else {
      this.dictOpen.set(true);
    }
  }

  protected closeDictionary(): void {
    this.dictOpen.set(false);
    // Sin esto, al reabrirlo a mano volvería a buscar la última palabra
    this.dictRequest.set(null);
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

  /** Entrada del índice; la del capítulo abierto queda resaltada. */
  protected tocItemClass(item: EpubTocItem): string {
    const base = 'w-full rounded-lg px-2 py-1.5 text-left text-sm transition-colors ';
    return item.label === this.chapter()
      ? base + 'bg-primary-50 font-semibold text-primary-700 dark:bg-primary-900/30 dark:text-primary-300'
      : base + 'hover:bg-slate-100 dark:hover:bg-slate-800';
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
    this.track({ ebookLocation: cfi });
  }

  goToChapter(item: EpubTocItem): void {
    this.tocOpen.set(false);
    void this.epub()?.goTo(item.href).then((opened) => {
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
