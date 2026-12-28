import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Book } from '../../core/models';
import { BookService } from '../../core/services/book.service';
import { readingPercent } from '../../core/utils/reading-progress';

/** «Seguí leyendo» en el teléfono: un libro a mano para continuar; los demás se deslizan de costado. */
@Component({
  selector: 'app-phone-reading',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink],
  host: { class: 'block' },
  template: `
    @if (first(); as book) {
      <h2 class="text-lg font-bold">Seguí leyendo</h2>
      <div class="card mt-2 p-4">
        <a [routerLink]="['/books', book.id]" class="flex gap-4">
          @if (bookService.coverUrl(book); as url) {
            <img [src]="url" alt="" class="h-32 w-[5.5rem] shrink-0 rounded-md object-cover" />
          } @else {
            <span class="flex h-32 w-[5.5rem] shrink-0 items-center justify-center rounded-md bg-primary-100 text-3xl dark:bg-primary-900/40" aria-hidden="true">📖</span>
          }
          <span class="flex min-w-0 flex-1 flex-col justify-center gap-1">
            <span class="line-clamp-2 font-semibold">{{ book.title }}</span>
            <span class="truncate text-sm text-slate-500 dark:text-slate-400">{{ book.author }}</span>
            @if (percent(book) !== null) {
              <span class="mt-1 text-xs text-slate-500 dark:text-slate-400">{{ percent(book) }}&nbsp;%</span>
              <span class="h-1.5 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700" aria-hidden="true">
                <span class="block h-full rounded-full bg-primary-500" [style.width.%]="percent(book)"></span>
              </span>
            }
            @if (finishes().get(book.id); as finish) {
              <span class="text-xs text-slate-500 dark:text-slate-400">A este ritmo lo terminás el {{ finish }}</span>
            }
          </span>
        </a>
        <a [routerLink]="book.ebookFormat ? ['/books', book.id, 'read'] : ['/books', book.id]" class="btn-primary touch-target mt-3 w-full justify-center">
          {{ book.ebookFormat ? 'Continuar' : 'Ver libro' }}
        </a>
      </div>
    }

    @if (others().length) {
      <h3 class="mt-4 text-sm font-semibold text-slate-500 dark:text-slate-400">Otros en curso</h3>
      <ul class="-mx-4 mt-2 flex snap-x scroll-px-4 gap-3 overflow-x-auto px-4 pb-2" role="list">
        @for (book of others(); track book.id) {
          <li class="w-24 shrink-0 snap-start">
            <a [routerLink]="['/books', book.id]" class="block">
              @if (bookService.coverUrl(book); as url) {
                <img [src]="url" alt="" class="h-36 w-24 rounded-md object-cover" />
              } @else {
                <span class="flex h-36 w-24 items-center justify-center rounded-md bg-primary-100 text-3xl dark:bg-primary-900/40" aria-hidden="true">📖</span>
              }
              <span class="mt-1 line-clamp-2 text-xs">{{ book.title }}</span>
            </a>
          </li>
        }
      </ul>
    }
  `
})
export class PhoneReadingComponent {
  protected readonly bookService = inject(BookService);

  readonly books = input.required<Book[]>();
  /** Fecha estimada de fin por id de libro, cuando se conoce el ritmo. */
  readonly finishes = input<ReadonlyMap<number, string>>(new Map());

  protected readonly first = computed(() => this.books()[0]);
  protected readonly others = computed(() => this.books().slice(1));
  protected readonly percent = readingPercent;
}
