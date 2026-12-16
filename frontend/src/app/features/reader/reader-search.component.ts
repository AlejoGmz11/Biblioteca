import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
  viewChild
} from '@angular/core';
import { MIN_QUERY_LENGTH, normalizeQuery } from '../../core/utils/search-text';
import { IconComponent } from '../../shared/components/icon.component';
import { BookSearcher, MAX_HITS, SearchHit, SearchRun, SearchSummary } from './book-search';

type Status = 'idle' | 'tooShort' | 'running' | 'done' | 'cancelled';

/**
 * Pestaña de búsqueda del lector: la caja, el avance mientras se recorre el libro y los resultados
 * a medida que salen. Se puede cancelar. No mueve el libro: avisa con {@link hitSelected} del
 * resultado elegido y el lector decide cómo llegar ahí.
 */
@Component({
  selector: 'app-reader-search',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [IconComponent],
  host: { class: 'flex h-full min-h-0 flex-col' },
  template: `
    <form class="px-4 pb-2 pt-2" role="search" (submit)="onSubmit($event)">
      <div class="relative">
        <span class="pointer-events-none absolute inset-y-0 left-3 flex items-center text-slate-400" aria-hidden="true">
          <app-icon name="search" [size]="16" />
        </span>
        <input
          #box
          type="search"
          class="input w-full py-1.5 pl-9 pr-3 text-sm"
          placeholder="Buscar en el libro"
          aria-label="Buscar en el libro"
          aria-describedby="reader-search-hint"
          autocomplete="off"
          autocapitalize="off"
          spellcheck="false"
          [value]="query()"
          (input)="query.set(box.value)"
          (keydown.escape)="escape.emit()"
        />
      </div>
      <div class="mt-2 flex items-center gap-2">
        <button type="submit" class="btn-primary !px-3 !py-1.5 text-sm" [disabled]="status() === 'running' || !searcher()">
          Buscar
        </button>
        @if (status() === 'running') {
          <button type="button" class="btn-secondary !px-3 !py-1.5 text-sm" (click)="cancel()">Cancelar</button>
        }
      </div>
    </form>

    <div class="px-4 pb-2 text-xs text-slate-500 dark:text-slate-400" aria-live="polite">
      @switch (status()) {
        @case ('running') {
          <p>
            Buscando… {{ progress().done }} de {{ progress().total || '…' }} {{ unit() }}
            @if (hits().length) {
              · {{ hits().length }} {{ hits().length === 1 ? 'resultado' : 'resultados' }}
            }
          </p>
        }
        @case ('tooShort') {
          <p role="alert">Escribe al menos {{ minLength }} letras para buscar.</p>
        }
        @case ('done') {
          @if (summary()?.failed) {
            <p role="alert">No se pudo recorrer el libro. Inténtalo de nuevo.</p>
          } @else if (summary()?.noText) {
            <p>Este libro no tiene texto que buscar{{ noTextHint() ? ' (' + noTextHint() + ')' : '' }}.</p>
          } @else if (hits().length === 0) {
            <p>No encontramos «{{ searched() }}».</p>
          } @else if (summary()?.truncated) {
            <p>Se muestran los primeros {{ maxHits }} resultados. Afina la búsqueda para ver los demás.</p>
          } @else {
            <p>{{ hits().length }} {{ hits().length === 1 ? 'resultado' : 'resultados' }}</p>
          }
        }
        @case ('cancelled') {
          <p>Búsqueda cancelada · {{ hits().length }} {{ hits().length === 1 ? 'resultado' : 'resultados' }}</p>
        }
        @default {
          <p id="reader-search-hint">
            No distingue tildes ni mayúsculas: «cancion» encuentra «canción». La ñ sí cuenta: «año» no es «ano».
          </p>
        }
      }
    </div>

    <ol class="min-h-0 flex-1 space-y-0.5 overflow-y-auto px-2 pb-4" role="list" aria-label="Resultados">
      @for (hit of hits(); track hit.id) {
        <li>
          <button
            type="button"
            class="w-full rounded-lg px-2 py-1.5 text-left text-sm transition-colors hover:bg-slate-100 dark:hover:bg-slate-800"
            [class.bg-primary-50]="selected() === hit.id"
            [class.dark:bg-primary-900/30]="selected() === hit.id"
            [attr.aria-current]="selected() === hit.id ? 'true' : null"
            (click)="open(hit)"
          >
            <span class="block text-xs font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">{{ hit.label }}</span>
            <span class="block break-words leading-snug">
              {{ hit.before }}<mark class="rounded bg-amber-200 px-0.5 text-slate-900 dark:bg-amber-400/30 dark:text-white">{{ hit.match }}</mark>{{ hit.after }}
            </span>
          </button>
        </li>
      }
    </ol>
  `
})
export class ReaderSearchComponent {
  private readonly box = viewChild<ElementRef<HTMLInputElement>>('box');

  /** Quien recorre el libro: el lector del formato abierto. */
  readonly searcher = input<BookSearcher | null>(null);
  /** Lo que se recorre, para decir cuánto falta: secciones (EPUB) o páginas (PDF). */
  readonly unit = input('secciones');
  /** Por qué un libro puede no tener texto, si se sabe («parece un PDF escaneado»). */
  readonly noTextHint = input('');

  readonly hitSelected = output<SearchHit>();
  /** Escape dentro de la caja: el lector cierra el panel. */
  readonly escape = output<void>();

  protected readonly minLength = MIN_QUERY_LENGTH;
  protected readonly maxHits = MAX_HITS;

  protected readonly query = signal('');
  protected readonly status = signal<Status>('idle');
  protected readonly hits = signal<SearchHit[]>([]);
  protected readonly progress = signal({ done: 0, total: 0 });
  protected readonly summary = signal<SearchSummary | null>(null);
  protected readonly selected = signal<number | null>(null);
  /** Lo que se buscó, tal como se escribió (la caja puede seguir cambiando). */
  protected readonly searched = signal('');

  private run: SearchRun | null = null;
  /** Número de la búsqueda en curso: lo que llegue de una anterior se descarta. */
  private current = 0;

  constructor() {
    // Otro libro u otro visor: lo de la búsqueda anterior ya no vale
    effect(() => {
      this.searcher();
      untracked(() => this.reset());
    });
    inject(DestroyRef).onDestroy(() => this.run?.cancel());
  }

  /** El cursor a la caja, con lo que había escrito seleccionado para reemplazarlo. */
  focus(): void {
    const input = this.box()?.nativeElement;
    input?.focus();
    input?.select();
  }

  protected onSubmit(event: Event): void {
    event.preventDefault();
    this.start(this.query());
  }

  /** Busca una consulta; también la usa quien abre la búsqueda con una palabra ya elegida. */
  start(query: string): void {
    const searcher = this.searcher();
    if (!searcher) return;
    this.run?.cancel();
    this.run = null;
    const id = ++this.current;
    this.hits.set([]);
    this.selected.set(null);
    this.summary.set(null);
    if (!normalizeQuery(query)) {
      this.status.set('tooShort');
      return;
    }
    this.searched.set(query.trim());
    this.progress.set({ done: 0, total: 0 });
    this.status.set('running');
    this.run = searcher.search(query, {
      onHits: (batch) => {
        if (id === this.current) this.hits.update((list) => [...list, ...batch]);
      },
      onProgress: (done, total) => {
        if (id === this.current) this.progress.set({ done, total });
      },
      onDone: (summary) => {
        if (id !== this.current) return;
        this.summary.set(summary);
        this.status.set('done');
      }
    });
  }

  protected cancel(): void {
    this.run?.cancel();
    this.run = null;
    this.current++;
    this.status.set('cancelled');
  }

  protected open(hit: SearchHit): void {
    this.selected.set(hit.id);
    this.hitSelected.emit(hit);
  }

  private reset(): void {
    this.run?.cancel();
    this.run = null;
    this.current++;
    this.hits.set([]);
    this.summary.set(null);
    this.selected.set(null);
    this.status.set('idle');
  }
}
