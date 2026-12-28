import { DecimalPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, LOCALE_ID, computed, inject, input, signal } from '@angular/core';
import { Stats } from '../../core/models';

/** Meses que se ven antes de pedir el año entero. */
const RECENT = 6;

/**
 * La actividad del año en el teléfono: una barra por mes, de la más nueva a la más vieja, con el
 * número escrito. Un mes enorme no deja ilegibles a los demás, como pasaba con los dos gráficos.
 */
@Component({
  selector: 'app-phone-activity',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DecimalPipe],
  host: { class: 'card block p-4' },
  template: `
    <div class="flex items-center justify-between gap-2">
      <div class="flex gap-1" role="group" aria-label="Qué mostrar">
        @for (option of options; track option.key) {
          <button type="button" class="filter-btn touch-target" [class.filter-btn-active]="show() === option.key"
                  [attr.aria-pressed]="show() === option.key" (click)="show.set(option.key)">
            {{ option.label }}
          </button>
        }
      </div>
      <p class="text-right text-xs text-slate-500 dark:text-slate-400">
        <span class="block text-lg font-bold text-slate-900 dark:text-white">{{ total() | number }}</span>
        en 12 meses
      </p>
    </div>

    <ul class="mt-3 space-y-2" role="list">
      @for (row of rows(); track row.month) {
        <li class="flex items-center gap-3 text-sm">
          <span class="w-9 shrink-0 capitalize text-slate-500 dark:text-slate-400">{{ row.label }}</span>
          <span class="h-3 flex-1" aria-hidden="true">
            <span class="block h-full rounded-full bg-primary-500" [style.width.%]="row.percent"></span>
          </span>
          <span class="w-14 shrink-0 text-right font-semibold tabular-nums">{{ row.count | number }}</span>
        </li>
      }
    </ul>

    <button type="button" class="btn-secondary touch-target mt-3 w-full justify-center" (click)="all.set(!all())" [attr.aria-expanded]="all()">
      {{ all() ? 'Ver menos' : 'Ver 12 meses' }}
    </button>
  `
})
export class PhoneActivityComponent {
  private readonly locale = inject(LOCALE_ID);

  readonly books = input.required<Stats['booksPerMonth']>();
  readonly pages = input<Stats['pagesPerMonth']>();

  protected readonly options = [
    { key: 'books', label: 'Libros' },
    { key: 'pages', label: 'Páginas' }
  ] as const;
  protected readonly show = signal<'books' | 'pages'>('books');
  protected readonly all = signal(false);

  private readonly months = computed(() => (this.show() === 'books' ? this.books() : this.pages() ?? []));
  protected readonly total = computed(() => this.months().reduce((sum, month) => sum + month.count, 0));

  protected readonly rows = computed(() => {
    const format = new Intl.DateTimeFormat(this.locale, { month: 'short' });
    const newestFirst = [...this.months()].reverse().slice(0, this.all() ? undefined : RECENT);
    const max = Math.max(1, ...newestFirst.map((month) => month.count));
    return newestFirst.map(({ month, count }) => {
      const [year, number] = month.split('-').map(Number);
      return { month, count, label: format.format(new Date(year, number - 1, 1)), percent: (count / max) * 100 };
    });
  });
}
