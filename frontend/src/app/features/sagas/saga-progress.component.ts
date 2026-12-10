import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { Saga } from '../../core/models';
import { nextReadText, sagaProgress, sagaProgressText } from '../../core/utils/saga-progress';

/** Cuántos libros de la saga se leyeron y, si se pide, qué sigue. */
@Component({
  selector: 'app-saga-progress',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
  template: `
    <div class="flex items-baseline justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
      <span>{{ text() }}</span>
      <span class="tabular-nums">{{ progress().percent }}&nbsp;%</span>
    </div>
    <div
      class="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700"
      role="progressbar"
      [attr.aria-label]="'Progreso de ' + saga().name"
      aria-valuemin="0"
      aria-valuemax="100"
      [attr.aria-valuenow]="progress().percent"
    >
      <div class="h-full rounded-full bg-primary-500 transition-[width]" [style.width.%]="progress().percent"></div>
    </div>
    @if (showNext() && next()) {
      <p class="mt-2 truncate text-sm font-medium text-slate-700 dark:text-slate-200">{{ next() }}</p>
    }
  `
})
export class SagaProgressComponent {
  readonly saga = input.required<Saga>();
  readonly showNext = input(true);

  protected readonly progress = computed(() => sagaProgress(this.saga()));
  protected readonly text = computed(() => sagaProgressText(this.progress()));
  protected readonly next = computed(() => nextReadText(this.saga().nextBook, this.saga().finishedCount));
}
