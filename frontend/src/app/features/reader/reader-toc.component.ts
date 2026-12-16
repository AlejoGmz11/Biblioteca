import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';

/** Una entrada del índice, sea de un EPUB (enlace) o de un PDF (página). */
export interface ReaderTocItem {
  label: string;
  /** Sangría: 0 para los capítulos, 1 para sus apartados… */
  level: number;
  /** Adónde lleva, para quien la abre: el enlace del capítulo o el número de página. */
  key: string | number;
}

/** Pestaña del índice del libro. La entrada del capítulo abierto queda resaltada. */
@Component({
  selector: 'app-reader-toc',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block h-full overflow-y-auto p-3' },
  template: `
    @if (items().length === 0) {
      <p class="px-2 text-xs text-slate-500 dark:text-slate-400">Este libro no incluye índice.</p>
    }
    <ul class="space-y-0.5" role="list" aria-label="Índice del libro">
      @for (item of items(); track $index) {
        <li>
          <button
            type="button"
            [class]="itemClass($index)"
            [attr.aria-current]="$index === current() ? 'true' : null"
            [style.padding-left.rem]="0.5 + item.level * 0.75"
            (click)="chosen.emit(item)"
          >
            {{ item.label }}
          </button>
        </li>
      }
    </ul>
  `
})
export class ReaderTocComponent {
  readonly items = input.required<ReaderTocItem[]>();
  /** Posición en `items` del capítulo abierto; -1 si no se sabe. */
  readonly current = input(-1);
  readonly chosen = output<ReaderTocItem>();

  protected itemClass(index: number): string {
    const base = 'w-full rounded-lg px-2 py-1.5 text-left text-sm transition-colors ';
    return index === this.current()
      ? base + 'bg-primary-50 font-semibold text-primary-700 dark:bg-primary-900/30 dark:text-primary-300'
      : base + 'hover:bg-slate-100 dark:hover:bg-slate-800';
  }
}
