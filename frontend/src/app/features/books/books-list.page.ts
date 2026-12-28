import { DOCUMENT } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  signal
} from '@angular/core';
import { RouterLink, ActivatedRoute, Router } from '@angular/router';
import { Subscription } from 'rxjs';
import {
  Book,
  BookFilters,
  BookSort,
  BookSortField,
  Category,
  PageResponse,
  ReadingStatus,
  Saga
} from '../../core/models';
import {
  BOOK_SORT_OPTIONS,
  DEFAULT_BOOK_SORT,
  formatSort,
  parseSort,
  sortByField,
  toggleSort
} from '../../core/utils/book-sort';
import { BookService } from '../../core/services/book.service';
import { CategoryService } from '../../core/services/category.service';
import { SagaService } from '../../core/services/saga.service';
import { SeoService } from '../../core/services/seo.service';
import { ToastService } from '../../core/services/toast.service';
import { BookCardComponent } from '../../shared/components/book-card.component';
import { BookTableComponent } from '../../shared/components/book-table.component';
import { ConfirmDialogComponent } from '../../shared/components/confirm-dialog.component';
import { FilterPanelComponent } from '../../shared/components/filter-panel.component';
import { PaginationComponent } from '../../shared/components/pagination.component';
import { SearchBarComponent } from '../../shared/components/search-bar.component';
import { IconComponent } from '../../shared/components/icon.component';
import { ViewportService } from '../../core/services/viewport.service';

type StatusFilter = ReadingStatus | '';

const STATUS_CHIPS: { label: string; value: StatusFilter; dot: string }[] = [
  { label: 'Todos',       value: '',         dot: 'bg-slate-400' },
  { label: 'Pendientes',  value: 'PENDING',  dot: 'bg-slate-500' },
  { label: 'Leyendo',     value: 'READING',  dot: 'bg-toffee-brown' },
  { label: 'Terminados',  value: 'FINISHED', dot: 'bg-dusty-olive' },
];

// Columnas del grid por ancho de pantalla (mismos cortes que los breakpoints de Tailwind).
const GRID_BREAKPOINTS = [
  { minWidth: 1536, columns: 6 },
  { minWidth: 1280, columns: 5 },
  { minWidth: 1024, columns: 4 },
  { minWidth: 640, columns: 3 }
] as const;
const GRID_MIN_COLUMNS = 3;
const GRID_SSR_COLUMNS = 4;
// Libros por página = columnas × filas, así cada página llena termina en una fila completa.
const GRID_ROWS = 3;
/** Último orden elegido en este navegador. */
const SORT_STORAGE_KEY = 'mylibrary-books-sort';

@Component({
  selector: 'app-books-list-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RouterLink,
    BookCardComponent,
    BookTableComponent,
    ConfirmDialogComponent,
    FilterPanelComponent,
    PaginationComponent,
    SearchBarComponent,
    IconComponent
  ],
  template: `
    <section aria-labelledby="books-title">

      <!-- ── Header ── -->
      <div class="mb-5 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 id="books-title" class="text-2xl font-bold font-serif">Mis libros</h1>
          <p class="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
            @if (page(); as result) {
              {{ result.totalElements }} libros en tu biblioteca
            } @else {
              &nbsp;
            }
          </p>
        </div>
        <a routerLink="/books/new" class="btn-primary flex items-center gap-1.5">
          <app-icon name="plus" [size]="16" />
          Añadir libro
        </a>
      </div>

      <!-- ── Toolbar ── -->
      <div class="mb-4 flex flex-wrap items-center gap-2">

        <!-- Search -->
        <div class="flex-1" style="min-width:180px; max-width:300px;">
          <app-search-bar [initialValue]="initialSearch" (search)="onSearch($event)" />
        </div>

        @if (viewport.phone()) {
          <!-- En el teléfono todo lo demás va en una hoja que sube desde abajo -->
          <button type="button" class="filter-btn touch-target flex items-center gap-1.5" (click)="showFilters.set(true)"
                  [attr.aria-expanded]="showFilters()" aria-haspopup="dialog">
            <app-icon name="bars-arrow-down" [size]="16" />
            Filtros
            @if (phoneFilterCount()) {
              <span class="flex h-5 w-5 items-center justify-center rounded-full bg-primary-600 text-xs font-bold text-white">
                {{ phoneFilterCount() }}
              </span>
            }
          </button>
        } @else {
        <!-- Status chips -->
        <div class="flex flex-wrap gap-1" role="group" aria-label="Filtrar por estado">
          @for (chip of STATUS_CHIPS; track chip.value) {
            <button
              type="button"
              class="status-chip"
              [class.active]="activeStatus() === chip.value"
              (click)="setStatus(chip.value)"
              [attr.aria-pressed]="activeStatus() === chip.value"
            >
              <span class="h-1.5 w-1.5 rounded-full" [class]="chip.dot"></span>
              {{ chip.label }}
            </button>
          }
        </div>

        <!-- Orden, filtros y vista: bajan juntos a otra línea si no entran -->
        <div class="ml-auto flex flex-wrap items-center justify-end gap-2">

          <!-- Orden -->
          <div class="flex items-center gap-1">
            <label for="book-sort" class="sr-only text-sm text-slate-500 xl:not-sr-only xl:mr-1 dark:text-slate-400">
              Ordenar por
            </label>
            <select id="book-sort" class="filter-btn cursor-pointer" (change)="onSortField($event)">
              @for (option of SORT_OPTIONS; track option.field) {
                <option [value]="option.field" [selected]="sort().field === option.field">{{ option.label }}</option>
              }
            </select>
            <button
              type="button"
              class="filter-btn !px-2.5"
              (click)="toggleDirection()"
              [attr.aria-label]="directionLabel()"
              [title]="directionLabel()"
            >
              <app-icon [name]="sort().direction === 'asc' ? 'arrow-up' : 'arrow-down'" [size]="14" />
            </button>
          </div>

          <!-- More filters toggle -->
          <button
            type="button"
            class="filter-btn flex items-center gap-1.5"
            [class.active]="showFilters()"
            (click)="showFilters.set(!showFilters())"
            [attr.aria-expanded]="showFilters()"
            aria-controls="advanced-filters"
          >
            <app-icon name="bars-arrow-down" [size]="14" />
            Filtros
            @if (hasAdvancedFilters()) {
              <span class="ml-0.5 flex h-4 w-4 items-center justify-center rounded-full
                           bg-primary-600 text-[0.65rem] font-bold text-white">
                {{ advancedFilterCount() }}
              </span>
            }
          </button>

          <!-- View toggle -->
          <div
            class="flex overflow-hidden rounded-lg border border-slate-200 dark:border-slate-700"
            role="group"
            aria-label="Modo de vista"
          >
            <button
              type="button"
              class="touch-target px-3 py-1.5 text-sm transition-colors"
              [class.bg-primary-600]="view() === 'cards'"
              [class.text-white]="view() === 'cards'"
              [class.text-slate-500]="view() !== 'cards'"
              [attr.aria-pressed]="view() === 'cards'"
              (click)="view.set('cards')"
              aria-label="Vista tarjetas"
            ><app-icon name="view-columns" [size]="16" /></button>
            <button
              type="button"
              class="touch-target px-3 py-1.5 text-sm transition-colors"
              [class.bg-primary-600]="view() === 'table'"
              [class.text-white]="view() === 'table'"
              [class.text-slate-500]="view() !== 'table'"
              [attr.aria-pressed]="view() === 'table'"
              (click)="view.set('table')"
              aria-label="Vista tabla"
            ><app-icon name="list" [size]="16" /></button>
          </div>
        </div>
        }
      </div>

      @if (viewport.phone()) {
        <div class="fixed inset-0 z-40 flex flex-col justify-end bg-black/50" [class.hidden]="!showFilters()"
             (click)="showFilters.set(false)" (keydown.escape)="showFilters.set(false)">
          <div role="dialog" aria-modal="true" aria-label="Filtros y orden" (click)="$event.stopPropagation()"
               class="max-h-[85dvh] overflow-y-auto rounded-t-2xl bg-white p-4 pb-6 dark:bg-slate-900">
            <div class="flex items-center justify-between">
              <h2 class="font-semibold">Filtros y orden</h2>
              <button type="button" class="icon-btn touch-target !w-11" (click)="showFilters.set(false)" aria-label="Cerrar filtros">
                <app-icon name="x-mark" [size]="20" />
              </button>
            </div>

            <div class="mt-3 flex flex-wrap gap-2" role="group" aria-label="Filtrar por estado">
              @for (chip of STATUS_CHIPS; track chip.value) {
                <button type="button" class="status-chip" [class.active]="activeStatus() === chip.value"
                        (click)="setStatus(chip.value)" [attr.aria-pressed]="activeStatus() === chip.value">
                  <span class="h-1.5 w-1.5 rounded-full" [class]="chip.dot"></span>
                  {{ chip.label }}
                </button>
              }
            </div>

            <div class="mt-4 flex items-center gap-2">
              <label for="book-sort-phone" class="text-sm">Ordenar por</label>
              <select id="book-sort-phone" class="filter-btn touch-target min-w-0 flex-1" (change)="onSortField($event)">
                @for (option of SORT_OPTIONS; track option.field) {
                  <option [value]="option.field" [selected]="sort().field === option.field">{{ option.label }}</option>
                }
              </select>
              <button type="button" class="filter-btn touch-target" (click)="toggleDirection()" [attr.aria-label]="directionLabel()">
                <app-icon [name]="sort().direction === 'asc' ? 'arrow-up' : 'arrow-down'" [size]="16" />
              </button>
            </div>

            <div class="mt-4 grid grid-cols-2 gap-2" role="group" aria-label="Modo de vista">
              <button type="button" class="filter-btn touch-target justify-center" [class.active]="view() === 'cards'"
                      [attr.aria-pressed]="view() === 'cards'" (click)="view.set('cards')">Portadas</button>
              <button type="button" class="filter-btn touch-target justify-center" [class.active]="view() === 'table'"
                      [attr.aria-pressed]="view() === 'table'" (click)="view.set('table')">Lista</button>
            </div>

            <div class="mt-4">
              <app-filter-panel
                [categories]="categories()"
                [sagas]="sagas()"
                [rating]="advancedFilters().rating ?? ''"
                (filtersChange)="onAdvancedFilters($event)"
              />
            </div>

            <button type="button" class="btn-primary touch-target mt-4 w-full justify-center" (click)="showFilters.set(false)">
              Ver {{ page()?.totalElements ?? 0 }} libros
            </button>
          </div>
        </div>
      }

      <!-- ── Advanced filters (collapsible) ── -->
      @if (showFilters() && !viewport.phone()) {
        <div
          id="advanced-filters"
          class="mb-4 rounded-xl border border-slate-200 bg-slate-50/80 p-4
                 backdrop-blur-sm dark:border-slate-700 dark:bg-slate-800/50"
        >
          <app-filter-panel
            [categories]="categories()"
            [sagas]="sagas()"
            [rating]="advancedFilters().rating ?? ''"
            (filtersChange)="onAdvancedFilters($event)"
          />
        </div>
      }

      <!-- ── Content ── -->
      <div aria-live="polite">
        @if (page(); as result) {
          @if (result.content.length === 0) {
            <div class="card flex flex-col items-center px-6 py-16 text-center">
              <span class="text-slate-200 dark:text-slate-700" aria-hidden="true">
                <app-icon name="book-open" [size]="52" [strokeWidth]="1.2" />
              </span>
              <p class="mt-4 font-semibold">No se encontraron libros</p>
              <p class="mt-1 text-sm text-slate-500">Probá con otros filtros o añadí tu primer libro.</p>
              <a routerLink="/books/new" class="btn-primary mt-5">Añadir libro</a>
            </div>
          } @else if (view() === 'cards') {
            <ul
              class="grid list-none gap-3"
              [style.grid-template-columns]="gridTemplate()"
              role="list"
            >
              @for (book of result.content; track book.id) {
                <li><app-book-card [book]="book" [compact]="viewport.phone()" /></li>
              }
            </ul>
          } @else {
            <app-book-table
              [books]="result.content"
              [sort]="sort()"
              (sortRequest)="onColumnSort($event)"
              (deleteRequest)="toDelete.set($event)"
            />
          }

          <div class="mt-6">
            <app-pagination
              [page]="result.page"
              [totalPages]="result.totalPages"
              (pageChange)="onPage($event)"
            />
          </div>

        } @else if (loadError()) {
          <div class="card p-8 text-center" role="alert">
            <span class="inline-flex text-camel" aria-hidden="true">
              <app-icon name="warning" [size]="32" />
            </span>
            <p class="mt-2 font-medium">No se pudieron cargar los libros</p>
            <p class="mt-1 text-sm text-slate-500 dark:text-slate-400">
              Verificá que el servidor esté disponible e intentá de nuevo.
            </p>
            <button type="button" class="btn-primary mt-4" (click)="retry()">Reintentar</button>
          </div>
        } @else {
          <!-- Skeleton grid -->
          <ul
            class="grid list-none gap-3"
            [style.grid-template-columns]="gridTemplate()"
            aria-label="Cargando libros…"
            role="list"
          >
            @for (_ of skeletons(); track $index) {
              <li>
                <div class="card overflow-hidden">
                  <div class="aspect-[2/3] w-full animate-pulse bg-slate-200 dark:bg-slate-700"></div>
                  <div class="space-y-2 p-3">
                    <div class="h-3 w-3/4 animate-pulse rounded bg-slate-200 dark:bg-slate-700"></div>
                    <div class="h-3 w-1/2 animate-pulse rounded bg-slate-100 dark:bg-slate-800"></div>
                  </div>
                </div>
              </li>
            }
          </ul>
        }
      </div>
    </section>

    <app-confirm-dialog
      [open]="toDelete() !== null"
      title="Eliminar libro"
      [message]="'¿Seguro que querés eliminar «' + (toDelete()?.title ?? '') + '»? Se perderá también su sesión de lectura.'"
      (confirmed)="confirmDelete()"
      (cancelled)="toDelete.set(null)"
    />
  `
})
export class BooksListPage {
  private readonly bookService = inject(BookService);
  private readonly categoryService = inject(CategoryService);
  private readonly sagaService = inject(SagaService);
  private readonly toast = inject(ToastService);
  private readonly document = inject(DOCUMENT);
  private readonly destroyRef = inject(DestroyRef);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);

  protected readonly STATUS_CHIPS = STATUS_CHIPS;
  protected readonly SORT_OPTIONS = BOOK_SORT_OPTIONS;

  protected readonly sort = signal<BookSort>(DEFAULT_BOOK_SORT);
  protected readonly directionLabel = computed(() =>
    this.sort().direction === 'asc'
      ? 'Orden ascendente. Cambiar a descendente'
      : 'Orden descendente. Cambiar a ascendente'
  );
  /** Petición del listado en curso: la siguiente la cancela. */
  private request: Subscription | null = null;

  private readonly gridColumns = signal(GRID_SSR_COLUMNS);
  protected readonly viewport = inject(ViewportService);
  private readonly pageSize = computed(() => this.gridColumns() * GRID_ROWS);
  protected readonly phoneFilterCount = computed(() => this.advancedFilterCount() + (this.activeStatus() ? 1 : 0));
  protected readonly gridTemplate = computed(
    () => `repeat(${this.gridColumns()}, minmax(0, 1fr))`
  );
  protected readonly skeletons = computed(() => Array.from({ length: this.pageSize() }));

  protected readonly page = signal<PageResponse<Book> | null>(null);
  protected readonly loadError = signal(false);
  protected readonly categories = signal<Category[]>([]);
  protected readonly sagas = signal<Saga[]>([]);
  protected readonly view = signal<'cards' | 'table'>('cards');
  protected readonly toDelete = signal<Book | null>(null);
  protected readonly activeStatus = signal<StatusFilter>('');
  protected readonly showFilters = signal(false);

  /** Tracks advanced filter values to show the badge count. */
  protected readonly advancedFilters = signal<Partial<BookFilters>>({});

  protected readonly advancedFilterCount = computed(() =>
    Object.values(this.advancedFilters()).filter((v) => v !== '' && v != null).length
  );

  protected readonly hasAdvancedFilters = computed(() => this.advancedFilterCount() > 0);

  protected initialSearch = '';
  private filters: BookFilters = { page: 0 };

  constructor() {
    inject(SeoService).apply({
      title: 'Mis libros — MyLibrary',
      description: 'Explorá, filtrá y gestioná todos los libros de tu biblioteca personal.',
      path: '/books'
    });
    this.categoryService.list().subscribe((categories) => this.categories.set(categories));
    this.sagaService.list().subscribe((sagas) => this.sagas.set(sagas));

    const queryParams = this.route.snapshot.queryParamMap;
    // La URL manda (volver desde un libro); si no trae orden, el último elegido
    this.sort.set(parseSort(queryParams.get('sort')) ?? parseSort(this.storedSort()) ?? DEFAULT_BOOK_SORT);
    this.filters = { ...this.filters, sort: this.sort() };
    const searchParam = queryParams.get('search');
    if (searchParam) {
      this.initialSearch = searchParam;
      this.filters = { ...this.filters, search: searchParam };
    }
    // ?rating=N llega desde «Mis valoraciones» del panel: se aplica y se muestra el filtro.
    const ratingParam = Number(queryParams.get('rating'));
    if (Number.isInteger(ratingParam) && ratingParam >= 1 && ratingParam <= 5) {
      this.filters = { ...this.filters, rating: ratingParam };
      this.advancedFilters.set({ rating: ratingParam });
      this.showFilters.set(true);
    }
    this.watchGridColumns();
    this.load();
  }

  protected setStatus(value: StatusFilter): void {
    this.activeStatus.set(value);
    this.filters = { ...this.filters, status: value, page: 0 };
    this.load();
  }

  onSearch(term: string): void {
    this.filters = { ...this.filters, search: term, page: 0 };
    this.load();
  }

  onAdvancedFilters(partial: Partial<BookFilters>): void {
    this.advancedFilters.update((current) => ({ ...current, ...partial }));
    this.filters = { ...this.filters, ...partial, page: 0 };
    this.load();
  }

  onPage(page: number): void {
    this.filters = { ...this.filters, page };
    this.load();
  }

  protected onSortField(event: Event): void {
    this.applySort(sortByField((event.target as HTMLSelectElement).value as BookSortField));
  }

  protected toggleDirection(): void {
    this.applySort(toggleSort(this.sort(), this.sort().field));
  }

  protected onColumnSort(field: BookSortField): void {
    this.applySort(toggleSort(this.sort(), field));
  }

  private applySort(sort: BookSort): void {
    this.sort.set(sort);
    this.filters = { ...this.filters, sort, page: 0 };
    this.storeSort(sort);
    // En la URL, para que «volver» desde un libro conserve el orden
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { sort: formatSort(sort) },
      queryParamsHandling: 'merge',
      replaceUrl: true
    });
    // Sin esqueleto: la tabla sigue en pantalla y el foco no salta de la cabecera pulsada
    this.load({ keepResults: true });
  }

  private storedSort(): string | null {
    try {
      return this.document.defaultView?.localStorage.getItem(SORT_STORAGE_KEY) ?? null;
    } catch {
      return null; // sin almacenamiento (SSR, modo privado)
    }
  }

  private storeSort(sort: BookSort): void {
    try {
      this.document.defaultView?.localStorage.setItem(SORT_STORAGE_KEY, formatSort(sort));
    } catch {
      /* sin almacenamiento: el orden dura mientras esté la URL */
    }
  }

  confirmDelete(): void {
    const book = this.toDelete();
    if (!book) {
      return;
    }
    this.bookService.delete(book.id).subscribe({
      next: () => {
        this.toDelete.set(null);
        this.toast.success(`«${book.title}» eliminado`);
        this.load();
      },
      error: () => {
        this.toDelete.set(null);
        this.toast.error('No se pudo eliminar el libro');
      }
    });
  }

  retry(): void {
    this.loadError.set(false);
    this.load();
  }

  private watchGridColumns(): void {
    const win = this.document.defaultView;
    if (!win?.matchMedia) {
      return;
    }
    const queries = GRID_BREAKPOINTS.map(({ minWidth, columns }) => ({
      columns,
      list: win.matchMedia(`(min-width: ${minWidth}px)`)
    }));
    const currentColumns = () =>
      queries.find((q) => q.list.matches)?.columns ?? GRID_MIN_COLUMNS;

    this.gridColumns.set(currentColumns());

    const onChange = () => this.changeColumns(currentColumns());
    queries.forEach((q) => q.list.addEventListener('change', onChange));
    this.destroyRef.onDestroy(() =>
      queries.forEach((q) => q.list.removeEventListener('change', onChange))
    );
  }

  private changeColumns(columns: number): void {
    if (columns === this.gridColumns()) {
      return;
    }
    // Conserva el primer libro visible al cambiar el tamaño de página.
    const firstIndex = (this.filters.page ?? 0) * this.pageSize();
    this.gridColumns.set(columns);
    this.filters = { ...this.filters, page: Math.floor(firstIndex / this.pageSize()) };
    this.load();
  }

  private load({ keepResults = false } = {}): void {
    if (!keepResults) this.page.set(null);
    this.loadError.set(false);
    // Una respuesta atrasada no debe pisar a la última petición
    this.request?.unsubscribe();
    this.request = this.bookService.list({ ...this.filters, size: this.pageSize() }).subscribe({
      next: (page) => this.page.set(page),
      error: () => {
        this.page.set(null);
        this.loadError.set(true);
      }
    });
  }
}
