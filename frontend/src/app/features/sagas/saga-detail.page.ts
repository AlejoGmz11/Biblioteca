import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { Saga, SagaBook, SagaDetail } from '../../core/models';
import { BookService } from '../../core/services/book.service';
import { SagaService } from '../../core/services/saga.service';
import { SeoService } from '../../core/services/seo.service';
import { ToastService } from '../../core/services/toast.service';
import { bookState, sagaKind } from '../../core/utils/saga-progress';
import { ConfirmDialogComponent } from '../../shared/components/confirm-dialog.component';
import { IconComponent } from '../../shared/components/icon.component';
import { StarRatingComponent } from '../../shared/components/star-rating.component';
import { ClickOutsideDirective } from '../../shared/directives/click-outside.directive';
import { SagaProgressComponent } from './saga-progress.component';

/** Una saga: cómo va, qué sigue, sus libros en orden y su edición. */
@Component({
  selector: 'app-saga-detail-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule,
    RouterLink,
    ConfirmDialogComponent,
    IconComponent,
    SagaProgressComponent,
    StarRatingComponent,
    ClickOutsideDirective
  ],
  template: `
    @if (saga(); as s) {
      <article aria-labelledby="saga-title">
        <div class="mb-5 flex items-center justify-between gap-3">
          <nav aria-label="Miga de pan" class="flex min-w-0 items-center gap-1.5 text-sm text-slate-500 dark:text-slate-400">
            <a routerLink="/sagas" class="flex shrink-0 items-center gap-1.5 hover:text-primary-600 dark:hover:text-primary-400">
              <app-icon name="books" [size]="14" /> Sagas
            </a>
            <app-icon name="chevron-right" [size]="14" class="shrink-0" />
            <span aria-current="page" class="min-w-0 truncate text-slate-700 dark:text-slate-200">{{ s.name }}</span>
          </nav>

          <div class="flex shrink-0 items-center gap-2">
            <button type="button" class="btn-secondary !px-3 sm:!px-4" aria-label="Editar saga" (click)="startEdit()" [disabled]="editing()">
              <app-icon name="pencil" [size]="15" /> <span class="hidden sm:inline">Editar</span>
            </button>
            <div class="relative" (appClickOutside)="menuOpen.set(false)">
              <button
                type="button"
                class="btn-secondary !px-2.5"
                aria-haspopup="menu"
                aria-controls="saga-menu"
                aria-label="Más acciones"
                [attr.aria-expanded]="menuOpen()"
                (click)="menuOpen.set(!menuOpen())"
                (keydown.escape)="menuOpen.set(false)"
              >
                <app-icon name="ellipsis-horizontal" [size]="18" />
              </button>
              @if (menuOpen()) {
                <div id="saga-menu" role="menu" class="card absolute right-0 z-20 mt-2 w-56 overflow-hidden py-1 shadow-lg">
                  <button role="menuitem" type="button" class="block w-full px-4 py-2 text-left text-sm hover:bg-slate-100 dark:hover:bg-slate-800"
                          (click)="menuOpen.set(false); startReorder()">Reordenar los libros</button>
                  <button role="menuitem" type="button" class="block w-full px-4 py-2 text-left text-sm hover:bg-slate-100 dark:hover:bg-slate-800"
                          (click)="menuOpen.set(false); startMerge()">Unir otra saga a esta</button>
                  <button role="menuitem" type="button" class="block w-full px-4 py-2 text-left text-sm text-red-600 hover:bg-slate-100 dark:text-red-400 dark:hover:bg-slate-800"
                          (click)="menuOpen.set(false); confirmDelete.set(true)">Eliminar saga</button>
                </div>
              }
            </div>
          </div>
        </div>

        <header>
          <p class="text-xs font-semibold uppercase tracking-wide text-primary-600 dark:text-primary-400">{{ kind(s) }}</p>
          <h1 id="saga-title" class="font-serif text-3xl font-bold leading-tight">{{ s.name }}</h1>
          <app-saga-progress [saga]="s" [showNext]="false" class="mt-3 max-w-md" />
        </header>

        @if (editing()) {
          <form class="card mt-5 space-y-3 p-4 sm:p-5" (ngSubmit)="save()" aria-label="Editar saga">
            <div class="grid gap-3 sm:grid-cols-[minmax(0,1fr)_12rem]">
              <div>
                <label class="label" for="saga-name">Nombre</label>
                <input id="saga-name" name="name" class="input" maxlength="255" required
                       [ngModel]="name()" (ngModelChange)="name.set($event)" />
              </div>
              <div>
                <label class="label" for="saga-total">Cuántos libros tiene</label>
                <input id="saga-total" name="total" type="number" min="1" max="100" class="input" placeholder="Sin indicar"
                       aria-describedby="saga-total-hint"
                       [ngModel]="total()" (ngModelChange)="total.set($event)" />
              </div>
            </div>
            <p id="saga-total-hint" class="text-xs text-slate-500 dark:text-slate-400">
              Opcional. Sirve para saber cuánto te falta aunque todavía no tengas todos los libros.
            </p>
            @if (formError()) {
              <p class="text-sm text-red-600 dark:text-red-400" role="alert">{{ formError() }}</p>
            }
            <div class="flex justify-end gap-2">
              <button type="button" class="btn-secondary" (click)="cancelEdit()">Cancelar</button>
              <button type="submit" class="btn-primary" [disabled]="saving()">Guardar</button>
            </div>
          </form>
        }

        @if (merging()) {
          <section class="card mt-5 space-y-3 p-4 sm:p-5" aria-labelledby="merge-title">
            <h2 id="merge-title" class="text-sm font-semibold">Unir otra saga a esta</h2>
            @if (others().length === 0) {
              <p class="text-sm text-slate-500 dark:text-slate-400">No tenés otras sagas para unir.</p>
            } @else {
              <label class="label" for="merge-with">Saga que se une</label>
              <select id="merge-with" class="input" [ngModel]="mergeWith()" (ngModelChange)="mergeWith.set($event)">
                <option [ngValue]="null">Elegí una…</option>
                @for (other of others(); track other.id) {
                  <option [ngValue]="other.id">{{ other.name }} ({{ other.bookCount }})</option>
                }
              </select>
              <p class="text-xs text-slate-500 dark:text-slate-400">
                Sus libros pasan a «{{ s.name }}» con el número que ya tienen, y ella se elimina.
              </p>
            }
            <div class="flex justify-end gap-2">
              <button type="button" class="btn-secondary" (click)="merging.set(false)">Cancelar</button>
              <button type="button" class="btn-primary" [disabled]="mergeWith() === null" (click)="confirmMerge.set(true)">
                Unir
              </button>
            </div>
          </section>
        }

        <!-- Qué sigue -->
        @if (s.nextBook; as next) {
          <section class="card mt-5 p-4 sm:p-5" aria-labelledby="next-title">
            <h2 id="next-title" class="cat-section-label mb-2">Qué sigue</h2>
            @if (next.kind === 'MISSING') {
              <p class="flex items-start gap-2 text-sm" role="status">
                <span class="mt-0.5 text-camel" aria-hidden="true"><app-icon name="warning" [size]="16" /></span>
                <span>
                  <strong>Te falta el n.º {{ next.missingOrder }}.</strong>
                  Cuando lo consigas, cargalo con ese número y la saga sigue de ahí.
                </span>
              </p>
            } @else {
              <a [routerLink]="['/books', next.bookId]" class="flex items-center gap-2 font-medium text-primary-700 hover:underline dark:text-primary-300">
                <app-icon name="play" [size]="14" />
                {{ next.kind === 'CONTINUE' ? 'Seguís con' : 'Sigue' }} «{{ next.title }}»
              </a>
            }
          </section>
        } @else if (s.finishedCount > 0) {
          <p class="card mt-5 p-4 text-sm font-medium sm:p-5" role="status">Saga completa: leíste todos los libros.</p>
        }

        <!-- Los libros -->
        <section class="mt-5" aria-labelledby="books-title">
          <div class="mb-2 flex flex-wrap items-center justify-between gap-2">
            <h2 id="books-title" class="cat-section-label">Libros</h2>
            @if (reordering()) {
              <div class="flex items-center gap-2">
                <p class="text-xs text-slate-500 dark:text-slate-400">Se numeran de 1 a {{ books().length }} en este orden.</p>
                <button type="button" class="btn-secondary !px-3 !py-1.5 !text-[13px]" (click)="cancelReorder()">Cancelar</button>
                <button type="button" class="btn-primary !px-3 !py-1.5 !text-[13px]" [disabled]="saving() || !orderChanged()" (click)="saveOrder()">
                  Guardar orden
                </button>
              </div>
            }
          </div>
          <ol class="card divide-y divide-slate-200 dark:divide-slate-700" role="list">
            @for (book of books(); track book.id; let i = $index; let first = $first; let last = $last) {
              <li class="flex items-center gap-3 p-3">
                <span class="w-7 shrink-0 text-center text-sm font-semibold tabular-nums text-slate-400">
                  {{ reordering() ? i + 1 : (book.order ?? '–') }}
                </span>
                @if (cover(book); as src) {
                  <img [src]="src" alt="" loading="lazy" class="h-14 w-10 shrink-0 rounded object-cover shadow-sm" />
                } @else {
                  <div class="h-14 w-10 shrink-0 rounded bg-primary-100 dark:bg-primary-900/40" aria-hidden="true"></div>
                }
                <div class="min-w-0 flex-1">
                  <a [routerLink]="['/books', book.id]" class="block truncate font-medium hover:underline">{{ book.title }}</a>
                  <p class="truncate text-xs text-slate-500 dark:text-slate-400">{{ book.author }}</p>
                  @if (book.rating && book.timesRead > 0) {
                    <app-star-rating [rating]="book.rating" [readonly]="true" class="text-sm" />
                  }
                </div>
                <span [class]="stateClass(book)">{{ state(book) }}</span>
                @if (reordering()) {
                  <div class="flex shrink-0 gap-1">
                    <button type="button" class="icon-btn !h-8 !w-8" [disabled]="first"
                            [attr.aria-label]="'Subir «' + book.title + '»'" (click)="move(i, -1)">
                      <app-icon name="arrow-up" [size]="14" />
                    </button>
                    <button type="button" class="icon-btn !h-8 !w-8" [disabled]="last"
                            [attr.aria-label]="'Bajar «' + book.title + '»'" (click)="move(i, 1)">
                      <app-icon name="arrow-down" [size]="14" />
                    </button>
                  </div>
                }
              </li>
            }
          </ol>
        </section>
      </article>
    } @else if (error()) {
      <div class="card mx-auto max-w-md p-6 text-center" role="alert">
        <p class="font-medium">No encontramos esta saga</p>
        <a routerLink="/sagas" class="btn-primary mt-4">Ver mis sagas</a>
      </div>
    } @else {
      <div class="animate-pulse space-y-4" role="status" aria-label="Cargando saga…">
        <div class="h-5 w-40 rounded bg-slate-200 dark:bg-slate-700"></div>
        <div class="h-9 w-2/3 rounded bg-slate-200 dark:bg-slate-700"></div>
        <div class="h-48 rounded-xl bg-slate-100 dark:bg-slate-800"></div>
      </div>
    }

    <app-confirm-dialog
      [open]="confirmMerge()"
      title="Unir las sagas"
      [message]="mergeMessage()"
      confirmLabel="Unir"
      (confirmed)="merge()"
      (cancelled)="confirmMerge.set(false)"
    />
    <app-confirm-dialog
      [open]="confirmDelete()"
      title="Eliminar saga"
      [message]="deleteMessage()"
      confirmLabel="Eliminar saga"
      (confirmed)="remove()"
      (cancelled)="confirmDelete.set(false)"
    />
  `
})
export class SagaDetailPage {
  private readonly service = inject(SagaService);
  private readonly bookService = inject(BookService);
  private readonly router = inject(Router);
  private readonly toast = inject(ToastService);
  private readonly seo = inject(SeoService);

  readonly id = input.required<string>();

  protected readonly saga = signal<SagaDetail | null>(null);
  protected readonly error = signal(false);
  protected readonly menuOpen = signal(false);
  protected readonly saving = signal(false);

  // Edición del nombre y el total
  protected readonly editing = signal(false);
  protected readonly name = signal('');
  protected readonly total = signal<number | null>(null);
  protected readonly formError = signal<string | null>(null);

  // Orden de los libros
  protected readonly reordering = signal(false);
  private readonly order = signal<SagaBook[]>([]);

  // Unir con otra saga
  protected readonly merging = signal(false);
  protected readonly others = signal<Saga[]>([]);
  protected readonly mergeWith = signal<number | null>(null);
  protected readonly confirmMerge = signal(false);

  protected readonly confirmDelete = signal(false);

  protected readonly kind = sagaKind;
  protected readonly state = bookState;

  /** Los libros como se muestran: en el orden nuevo mientras se reordena. */
  protected readonly books = computed(() => (this.reordering() ? this.order() : (this.saga()?.books ?? [])));
  protected readonly orderChanged = computed(() => {
    const saved = this.saga()?.books ?? [];
    return this.order().some((book, index) => book.id !== saved[index]?.id);
  });

  protected readonly mergeMessage = computed(() => {
    const other = this.others().find((saga) => saga.id === this.mergeWith());
    return `Los libros de «${other?.name ?? ''}» pasan a «${this.saga()?.name ?? ''}» y esa saga se elimina. No se puede deshacer.`;
  });
  protected readonly deleteMessage = computed(
    () =>
      `Los ${this.saga()?.bookCount ?? 0} libros de «${this.saga()?.name ?? ''}» pasan a ser autoconclusivos y pierden su número. ` +
      'Los libros no se borran.'
  );

  constructor() {
    // La ruta /sagas/:id se reutiliza al cambiar de saga: se carga de nuevo cada vez
    effect(() => {
      const id = Number(this.id());
      this.saga.set(null);
      this.error.set(false);
      this.editing.set(false);
      this.reordering.set(false);
      this.merging.set(false);
      this.load(id);
    });
  }

  protected cover(book: SagaBook): string | null {
    return this.bookService.coverUrl({ imageUrl: book.imageUrl ?? null, imagePath: book.imagePath ?? null });
  }

  protected stateClass(book: SagaBook): string {
    const base = 'shrink-0 rounded-full px-2.5 py-0.5 text-xs font-semibold ';
    if (book.status === 'READING') return base + 'bg-toffee-brown text-amber-100';
    if (book.timesRead > 0) return base + 'bg-dusty-olive text-green-100';
    return base + 'bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-200';
  }

  // --- nombre y total ---

  protected startEdit(): void {
    const saga = this.saga();
    if (!saga) return;
    this.name.set(saga.name);
    this.total.set(saga.totalBooks ?? null);
    this.formError.set(null);
    this.editing.set(true);
  }

  protected cancelEdit(): void {
    this.editing.set(false);
  }

  protected save(): void {
    const saga = this.saga();
    const name = this.name().trim();
    if (!saga || this.saving()) return;
    if (!name) {
      this.formError.set('El nombre es obligatorio');
      return;
    }
    const total = this.total();
    if (total !== null && (!Number.isInteger(total) || total < 1 || total > 100)) {
      this.formError.set('El total tiene que ser un número entre 1 y 100');
      return;
    }
    this.saving.set(true);
    this.service.update(saga.id, { name, totalBooks: total }).subscribe({
      next: (detail) => {
        this.saving.set(false);
        this.editing.set(false);
        this.show(detail);
        this.toast.success('Saga actualizada');
      },
      error: (error: HttpErrorResponse) => {
        this.saving.set(false);
        this.formError.set(error.error?.message ?? 'No se pudo guardar la saga');
      }
    });
  }

  // --- orden ---

  protected startReorder(): void {
    this.order.set([...(this.saga()?.books ?? [])]);
    this.reordering.set(true);
  }

  protected cancelReorder(): void {
    this.reordering.set(false);
  }

  protected move(index: number, delta: -1 | 1): void {
    const target = index + delta;
    this.order.update((books) => {
      if (target < 0 || target >= books.length) return books;
      const moved = [...books];
      [moved[index], moved[target]] = [moved[target], moved[index]];
      return moved;
    });
  }

  protected saveOrder(): void {
    const saga = this.saga();
    if (!saga || this.saving()) return;
    this.saving.set(true);
    this.service.reorder(saga.id, this.order().map((book) => book.id)).subscribe({
      next: (detail) => {
        this.saving.set(false);
        this.reordering.set(false);
        this.show(detail);
        this.toast.success('Orden guardado');
      },
      error: () => {
        this.saving.set(false);
        this.toast.error('No se pudo guardar el orden');
      }
    });
  }

  // --- unir y eliminar ---

  protected startMerge(): void {
    this.mergeWith.set(null);
    this.merging.set(true);
    this.service.list().subscribe({
      next: (sagas) => this.others.set(sagas.filter((saga) => saga.id !== this.saga()?.id)),
      error: () => this.toast.error('No se pudieron cargar las otras sagas')
    });
  }

  protected merge(): void {
    const saga = this.saga();
    const other = this.mergeWith();
    this.confirmMerge.set(false);
    if (!saga || other === null) return;
    this.service.merge(saga.id, other).subscribe({
      next: (detail) => {
        this.merging.set(false);
        this.show(detail);
        this.toast.success('Sagas unidas');
      },
      error: () => this.toast.error('No se pudieron unir las sagas')
    });
  }

  protected remove(): void {
    const saga = this.saga();
    this.confirmDelete.set(false);
    if (!saga) return;
    this.service.remove(saga.id).subscribe({
      next: () => {
        this.toast.success('Saga eliminada');
        void this.router.navigate(['/sagas']);
      },
      error: () => this.toast.error('No se pudo eliminar la saga')
    });
  }

  private load(id: number): void {
    this.service.get(id).subscribe({
      next: (detail) => this.show(detail),
      error: () => this.error.set(true)
    });
  }

  private show(detail: SagaDetail): void {
    this.saga.set(detail);
    this.seo.apply({
      title: `${detail.name} — MyLibrary`,
      description: `${detail.name}: ${detail.finishedCount} de ${detail.ownedCount} libros leídos.`,
      path: `/sagas/${detail.id}`
    });
  }
}
