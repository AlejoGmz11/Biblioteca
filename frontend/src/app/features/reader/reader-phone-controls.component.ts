import { ChangeDetectionStrategy, Component, input, output, signal } from '@angular/core';
import { IconComponent } from '../../shared/components/icon.component';

/** Controles del lector en el teléfono: una hoja que sube desde abajo al tocar el centro de la página. */
@Component({
  selector: 'app-reader-phone-controls',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [IconComponent],
  host: {
    class:
      'block rounded-t-2xl border-t border-slate-200 bg-white px-3 pb-4 pt-2 text-slate-600 shadow-lg dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
  },
  template: `
    <div class="flex items-center gap-2 text-xs">
      <button type="button" class="icon-btn touch-target !w-11" (click)="turn.emit(-1)" [disabled]="!canPrev()" aria-label="Página anterior">
        <app-icon name="chevron-left" [size]="18" />
      </button>
      <p class="min-w-0 flex-1 text-center">{{ chapterLeft() }}</p>
      <button type="button" class="icon-btn touch-target !w-11" (click)="turn.emit(1)" [disabled]="!canNext()" aria-label="Página siguiente">
        <app-icon name="chevron-right" [size]="18" />
      </button>
    </div>
    <div class="mx-2 my-2 h-1 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700" aria-hidden="true">
      <div class="h-full rounded-full bg-primary-500" [style.width.%]="percent() ?? 0"></div>
    </div>

    @if (sizeOpen()) {
      <div class="flex items-center justify-center gap-4 py-1" role="group" [attr.aria-label]="isPdf() ? 'Zoom' : 'Tamaño de letra'">
        <button type="button" class="icon-btn touch-target !w-11" (click)="resize.emit(-1)" [attr.aria-label]="isPdf() ? 'Reducir' : 'Letra más pequeña'">
          <app-icon name="minus" [size]="18" />
        </button>
        <span class="w-14 text-center text-sm tabular-nums">{{ size() }} %</span>
        <button type="button" class="icon-btn touch-target !w-11" (click)="resize.emit(1)" [attr.aria-label]="isPdf() ? 'Ampliar' : 'Letra más grande'">
          <app-icon name="plus" [size]="18" />
        </button>
      </div>
    }

    <div class="grid auto-cols-fr grid-flow-col text-xs">
      @if (hasToc()) {
        <button type="button" class="sheet-action" (click)="toc.emit()">
          <app-icon name="list" [size]="22" />
          Índice
        </button>
      }
      <button type="button" class="sheet-action" (click)="sizeOpen.set(!sizeOpen())" [attr.aria-expanded]="sizeOpen()">
        <span class="h-[1.375rem] text-lg font-semibold leading-[1.375rem]" aria-hidden="true">Aa</span>
        {{ isPdf() ? 'Zoom' : 'Letra' }}
      </button>
      <button type="button" class="sheet-action" (click)="themeToggle.emit()">
        <app-icon [name]="dark() ? 'sun' : 'moon'" [size]="22" />
        {{ dark() ? 'Claro' : 'Oscuro' }}
      </button>
      <button type="button" class="sheet-action" (click)="dictionary.emit()">
        <app-icon name="book-open" [size]="22" />
        Diccionario
      </button>
    </div>
  `,
  styles: `
    .sheet-action {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 0.25rem;
      min-height: 3.25rem;
      padding-top: 0.5rem;
    }
  `
})
export class ReaderPhoneControlsComponent {
  readonly chapterLeft = input('');
  readonly percent = input<number | null>(null);
  readonly canPrev = input(true);
  readonly canNext = input(true);
  readonly hasToc = input(true);
  readonly isPdf = input(false);
  /** Letra (EPUB) o zoom (PDF), en porcentaje. */
  readonly size = input(100);
  readonly dark = input(false);

  readonly turn = output<1 | -1>();
  /** −1 achica, 1 agranda. */
  readonly resize = output<1 | -1>();
  readonly toc = output<void>();
  readonly dictionary = output<void>();
  readonly themeToggle = output<void>();

  protected readonly sizeOpen = signal(false);
}
