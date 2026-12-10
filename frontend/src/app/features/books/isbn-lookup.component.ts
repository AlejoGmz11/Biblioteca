import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, input, output, signal } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { RouterLink } from '@angular/router';
import { Subscription } from 'rxjs';
import { IsbnLookup } from '../../core/models';
import { ConnectivityService } from '../../core/services/connectivity.service';
import { IsbnService } from '../../core/services/isbn.service';
import { normalizeIsbn } from '../../core/utils/isbn';
import { IconComponent } from '../../shared/components/icon.component';

/** Lo que hay ahora en el formulario del libro, para saber qué campos están vacíos. */
export interface IsbnFormValues {
  title: string | null;
  author: string | null;
  isbn: string | null;
  pages: number | null;
  imageUrl: string | null;
  /** Hay una portada subida como archivo aunque no haya enlace. */
  hasCover: boolean;
  description: string | null;
}

/** Los campos que la búsqueda puede rellenar. */
export interface IsbnPatch {
  title?: string;
  author?: string;
  isbn?: string;
  pages?: number;
  imageUrl?: string;
  description?: string;
}

type Field = keyof IsbnPatch;
type RowState = 'empty' | 'same' | 'different';

interface Row {
  field: Field;
  label: string;
  /** Lo que trae la búsqueda, para mostrar. */
  shown: string;
  /** Lo que hay ahora en el formulario, para mostrar. */
  now: string;
  state: RowState;
  value: string | number;
}

const MAX_SHOWN = 160;

function messageFor(error: unknown): string {
  if (error instanceof HttpErrorResponse) {
    if (error.status === 0) {
      return 'No hay conexión con el servidor. Probá de nuevo en un momento o cargá el libro a mano.';
    }
    const message = (error.error as { message?: unknown } | null)?.message;
    if (typeof message === 'string' && message) {
      return message;
    }
  }
  return 'No se pudo buscar el ISBN. Probá de nuevo en un momento o cargá el libro a mano.';
}

const clip = (text: string) => (text.length > MAX_SHOWN ? text.slice(0, MAX_SHOWN).trimEnd() + '…' : text);
const sameText = (a: string, b: string) => a.normalize('NFC').toLowerCase() === b.normalize('NFC').toLowerCase();

/**
 * Busca un libro por su ISBN y deja revisar los datos antes de aplicarlos: solo se rellenan los
 * campos vacíos y reemplazar uno que ya tiene datos se pide campo por campo. No toca el formulario:
 * avisa con {@link applied} de lo que se eligió.
 */
@Component({
  selector: 'app-isbn-lookup',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, IconComponent],
  template: `
    <div [class]="showInput() ? 'card p-6' : ''">
      @if (showInput()) {
        <h2 id="isbn-title" class="flex items-center gap-2 font-semibold">
          <span class="text-primary-600 dark:text-primary-400" aria-hidden="true">
            <app-icon name="search" [size]="18" />
          </span>
          Buscar por ISBN
        </h2>
        <p id="isbn-help" class="mt-1 text-sm text-slate-500 dark:text-slate-400">
          Escribí el ISBN (está en la contraportada, de 10 o 13 cifras) y traemos el título, el autor, las
          páginas y la portada. Antes de aplicar nada los revisás.
        </p>
        <form class="mt-4 flex flex-col gap-2 sm:flex-row" (submit)="submit($event)" novalidate>
          <div class="flex-1">
            <label class="sr-only" for="isbn-search">ISBN a buscar</label>
            <input
              id="isbn-search"
              name="isbn"
              type="text"
              class="input"
              autocomplete="off"
              autocapitalize="off"
              spellcheck="false"
              placeholder="978-84-376-0494-7"
              aria-describedby="isbn-help"
              [value]="typed()"
              [attr.aria-invalid]="status() === 'invalid' ? 'true' : null"
              (input)="onInput($event)"
            />
          </div>
          <button type="submit" class="btn-primary" [disabled]="!online() || status() === 'loading'">
            {{ status() === 'loading' ? 'Buscando…' : 'Buscar' }}
          </button>
        </form>
        @if (!online()) {
          <p class="mt-2 text-sm text-slate-500 dark:text-slate-400" role="status">
            Sin conexión: la búsqueda por ISBN necesita internet. Podés cargar el libro a mano en el formulario.
          </p>
        }
      }

      <!-- Lo que los lectores de pantalla deben anunciar al cambiar el resultado -->
      <p class="sr-only" role="status">{{ announcement() }}</p>

      @switch (status()) {
        @case ('loading') {
          <p class="text-sm text-slate-500 dark:text-slate-400" [class.mt-4]="showInput()">Buscando el ISBN…</p>
        }
        @case ('invalid') {
          <p class="error-text" role="alert">{{ invalidMessage() }}</p>
        }
        @case ('error') {
          <div
            class="rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-800 dark:border-red-800 dark:bg-red-950/40 dark:text-red-200"
            [class.mt-4]="showInput()"
            role="alert"
          >
            {{ error() }}
          </div>
        }
        @case ('done') {
          @if (result(); as found) {
            <div
              class="rounded-lg border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-700 dark:bg-slate-800/40"
              [class.mt-5]="showInput()"
            >
              @if (duplicateId(); as existing) {
                <div
                  class="mb-4 flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200"
                  role="alert"
                >
                  <span class="mt-0.5 shrink-0" aria-hidden="true"><app-icon name="warning" [size]="16" /></span>
                  <p>
                    Ya tenés este libro en tu biblioteca.
                    <a [routerLink]="['/books', existing]" class="font-medium underline">Ver el libro</a>
                  </p>
                </div>
              }

              @if (found.found) {
                <div class="flex gap-4">
                  @if (found.imageUrl && !coverBroken()) {
                    <img
                      [src]="found.imageUrl"
                      alt=""
                      class="h-28 w-auto shrink-0 rounded shadow"
                      loading="lazy"
                      referrerpolicy="no-referrer"
                      (error)="coverBroken.set(true)"
                    />
                  }
                  <div class="min-w-0 flex-1">
                    <p class="font-serif text-lg font-semibold leading-snug">{{ found.title }}</p>
                    <p class="text-sm text-slate-600 dark:text-slate-300">{{ found.author || 'Autor sin datos' }}</p>
                    <p class="mt-1 text-xs text-slate-400">
                      ISBN {{ found.isbn13 }}@if (found.pages) { · {{ found.pages }} páginas }
                    </p>
                    @if (found.sourceUrl) {
                      <p class="mt-1 text-xs text-slate-400">
                        Datos de
                        <a [href]="found.sourceUrl" target="_blank" rel="noopener noreferrer" class="underline">{{
                          found.source || 'el servicio'
                        }}</a>
                      </p>
                    }
                  </div>
                </div>

                <ul class="mt-4 divide-y divide-slate-200 dark:divide-slate-700" aria-label="Datos que se pueden aplicar">
                  @for (row of rows(); track row.field) {
                    <li class="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2">
                      <div class="min-w-0 flex-1">
                        <p class="text-xs font-medium uppercase tracking-wide text-slate-400">{{ row.label }}</p>
                        <p class="break-words text-sm">{{ row.shown }}</p>
                        @if (row.state === 'different') {
                          <p class="break-words text-xs text-slate-400">Ahora: {{ row.now }}</p>
                        }
                      </div>
                      @switch (row.state) {
                        @case ('empty') {
                          <span class="text-xs font-medium text-primary-700 dark:text-primary-300">Se completa</span>
                        }
                        @case ('same') {
                          <span class="text-xs text-slate-400">Ya está igual</span>
                        }
                        @case ('different') {
                          <button
                            type="button"
                            class="btn-secondary !px-3 !py-1 text-xs"
                            [attr.aria-label]="'Reemplazar ' + row.label.toLowerCase()"
                            (click)="replace(row)"
                          >
                            Reemplazar
                          </button>
                        }
                      }
                    </li>
                  }
                </ul>

                <div class="mt-4 flex flex-wrap gap-3">
                  <button type="button" class="btn-primary" [disabled]="emptyCount() === 0" (click)="fillEmpty()">
                    Completar los campos vacíos
                  </button>
                  <button type="button" class="btn-secondary" (click)="dismiss()">Descartar</button>
                </div>
                <p class="mt-3 text-xs text-slate-400">
                  Lo que ya escribiste no se toca salvo que elijas «Reemplazar» en ese campo.
                </p>
              } @else {
                <p class="font-medium">No encontramos este ISBN</p>
                <p class="mt-1 text-sm text-slate-500 dark:text-slate-400">
                  Cargá los datos del libro a mano en el formulario. Si querés, guardá igual el ISBN {{ found.isbn13 }}.
                </p>
                <div class="mt-3 flex flex-wrap gap-3">
                  @if (!isbnApplied()) {
                    <button type="button" class="btn-secondary" (click)="useIsbn()">Usar este ISBN</button>
                  }
                  <button type="button" class="btn-secondary" (click)="dismiss()">Cerrar</button>
                </div>
              }
            </div>
          }
        }
      }
    </div>
  `
})
export class IsbnLookupComponent {
  private readonly isbnService = inject(IsbnService);
  private readonly connectivity = inject(ConnectivityService);

  /** Con su propio campo de ISBN (alta) o sin él, para buscar el que ya está en el formulario (edición). */
  readonly showInput = input(true);
  readonly current = input.required<IsbnFormValues>();
  /** El libro que se está editando: de un «ya lo tenés» no se avisa contra sí mismo. */
  readonly bookId = input<number | null>(null);
  readonly applied = output<IsbnPatch>();

  protected readonly online = this.connectivity.online;
  protected readonly typed = signal('');
  protected readonly status = signal<'idle' | 'invalid' | 'loading' | 'done' | 'error'>('idle');
  protected readonly result = signal<IsbnLookup | null>(null);
  protected readonly error = signal('');
  protected readonly invalidMessage = signal('');
  /** La portada no cargó (sin red, bloqueada): se oculta en lugar de mostrar el ícono roto. */
  protected readonly coverBroken = signal(false);

  private request?: Subscription;

  constructor() {
    inject(DestroyRef).onDestroy(() => this.request?.unsubscribe());
  }

  /** Un libro del usuario con este ISBN, salvo el que se está editando. */
  protected readonly duplicateId = computed(() => {
    const existing = this.result()?.existingBookId;
    return existing && existing !== this.bookId() ? existing : null;
  });

  protected readonly rows = computed<Row[]>(() => {
    const found = this.result();
    if (!found?.found) {
      return [];
    }
    const now = this.current();
    const rows: Row[] = [];
    if (found.title) rows.push(this.textRow('title', 'Título', found.title, now.title));
    if (found.author) rows.push(this.textRow('author', 'Autor', found.author, now.author));
    rows.push(this.isbnRow(found.isbn13, now.isbn));
    if (found.pages) rows.push(this.pagesRow(found.pages, now.pages));
    if (found.imageUrl) rows.push(this.coverRow(found.imageUrl, now));
    if (found.description) rows.push(this.textRow('description', 'Descripción', found.description, now.description));
    return rows;
  });

  protected readonly emptyCount = computed(() => this.rows().filter((row) => row.state === 'empty').length);

  protected readonly announcement = computed(() => {
    const found = this.result();
    switch (this.status()) {
      case 'loading':
        return 'Buscando el ISBN…';
      case 'done':
        return found?.found ? `Encontramos «${found.title}». Revisá los datos antes de aplicarlos.` : 'No encontramos este ISBN.';
      default:
        return '';
    }
  });

  /** El ISBN del formulario ya es el de la búsqueda. */
  protected readonly isbnApplied = computed(() => normalizeIsbn(this.current().isbn) === this.result()?.isbn13);

  /** Busca un ISBN. Lo usa el formulario de la edición, que lo toma de su propio campo. */
  search(raw: string | null | undefined): void {
    this.request?.unsubscribe();
    const isbn = normalizeIsbn(raw);
    if (!isbn) {
      this.result.set(null);
      this.invalidMessage.set(
        raw?.trim() ? 'El ISBN no es válido: revisá los números (son 10 o 13 cifras).' : 'Escribí un ISBN para buscar.'
      );
      this.status.set('invalid');
      return;
    }
    if (!this.online()) {
      return;
    }
    this.status.set('loading');
    this.result.set(null);
    this.coverBroken.set(false);
    this.request = this.isbnService.lookup(isbn).subscribe({
      next: (found) => {
        this.result.set(found);
        this.status.set('done');
      },
      error: (error: unknown) => {
        this.error.set(messageFor(error));
        this.status.set('error');
      }
    });
  }

  protected onInput(event: Event): void {
    this.typed.set((event.target as HTMLInputElement).value);
  }

  protected submit(event: Event): void {
    event.preventDefault();
    this.search(this.typed());
  }

  protected fillEmpty(): void {
    this.emit(this.rows().filter((row) => row.state === 'empty'));
  }

  protected replace(row: Row): void {
    this.emit([row]);
  }

  /** Cuando el servicio no tiene el libro, al menos se conserva el ISBN normalizado. */
  protected useIsbn(): void {
    const isbn = this.result()?.isbn13;
    if (isbn) {
      this.applied.emit({ isbn });
    }
  }

  protected dismiss(): void {
    this.request?.unsubscribe();
    this.result.set(null);
    this.status.set('idle');
  }

  private emit(rows: Row[]): void {
    if (rows.length === 0) {
      return;
    }
    const patch: IsbnPatch = {};
    for (const row of rows) {
      Object.assign(patch, { [row.field]: row.value });
    }
    this.applied.emit(patch);
  }

  // --- una fila por campo: lo que trae la búsqueda frente a lo que hay en el formulario ---

  private textRow(field: Field, label: string, value: string, current: string | null): Row {
    const now = (current ?? '').trim();
    const state: RowState = !now ? 'empty' : sameText(now, value) ? 'same' : 'different';
    return { field, label, shown: clip(value), now: clip(now), state, value };
  }

  private isbnRow(value: string, current: string | null): Row {
    const now = (current ?? '').trim();
    const state: RowState = !now ? 'empty' : normalizeIsbn(now) === value ? 'same' : 'different';
    return { field: 'isbn', label: 'ISBN', shown: value, now, state, value };
  }

  private pagesRow(value: number, current: number | null): Row {
    const state: RowState = !current ? 'empty' : current === value ? 'same' : 'different';
    return { field: 'pages', label: 'Páginas', shown: `${value} páginas`, now: `${current} páginas`, state, value };
  }

  private coverRow(value: string, now: IsbnFormValues): Row {
    const url = (now.imageUrl ?? '').trim();
    const state: RowState = !url && !now.hasCover ? 'empty' : url === value ? 'same' : 'different';
    return {
      field: 'imageUrl',
      label: 'Portada',
      shown: 'La de la búsqueda (arriba)',
      now: url ? 'Otra imagen' : 'Una imagen subida',
      state,
      value
    };
  }
}
