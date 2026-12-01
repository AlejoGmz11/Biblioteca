import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { IconComponent } from '../../shared/components/icon.component';

/**
 * Aviso del lector con una acción. Flota sobre la página: si ocupara sitio, el
 * libro se volvería a maquetar.
 */
@Component({
  selector: 'app-reader-notice',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [IconComponent],
  host: { class: 'pointer-events-none absolute inset-x-0 bottom-3 z-10 flex justify-center px-3' },
  template: `
    <div
      class="pointer-events-auto flex items-center gap-2 rounded-xl border border-slate-200 bg-white py-1.5 pl-3 pr-1.5
             text-sm shadow-lg dark:border-slate-700 dark:bg-slate-800"
    >
      <p role="status">{{ message() }}</p>
      <button
        type="button"
        class="shrink-0 rounded-lg px-2 py-1 font-semibold text-primary-700 hover:bg-primary-50
               dark:text-primary-300 dark:hover:bg-primary-900/30"
        (click)="action.emit()"
      >
        {{ actionLabel() }}
      </button>
      <button type="button" class="icon-btn !h-8 !w-8 shrink-0" aria-label="Cerrar aviso" (click)="dismissed.emit()">
        <app-icon name="x-mark" [size]="14" />
      </button>
    </div>
  `
})
export class ReaderNoticeComponent {
  readonly message = input.required<string>();
  readonly actionLabel = input.required<string>();
  readonly action = output<void>();
  readonly dismissed = output<void>();
}
