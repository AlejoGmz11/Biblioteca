import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { Activity, ActivityDay } from '../../core/models';
import { dayOf, spanishDate } from '../../core/utils/local-date';
import { IconComponent } from '../../shared/components/icon.component';

/** Desde cuántas páginas en un día se sube de intensidad. */
const PAGES_LEVELS = [20, 50];

interface Cell {
  /** 0 sin actividad … 3 la mayor. */
  level: number;
  title: string;
}

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

function cell(date: string, finished: number, reading: ActivityDay | undefined): Cell {
  const parts: string[] = [];
  let level = 0;
  if (reading?.read) {
    const pages = Math.round(reading.pages);
    parts.push(pages > 0 ? plural(pages, 'página', 'páginas') : 'con lectura');
    level = 1 + PAGES_LEVELS.filter((threshold) => pages >= threshold).length;
  }
  if (finished > 0) {
    parts.push(plural(finished, 'libro terminado', 'libros terminados'));
    level = Math.max(level, Math.min(3, finished));
  }
  const label = dayOf(date).toLocaleDateString('es', { day: 'numeric', month: 'short', year: 'numeric' });
  return { level, title: `${label}: ${parts.join(' · ') || 'sin actividad'}` };
}

/**
 * Mapa de actividad del último año: páginas leídas por día y, para antes de que
 * se midieran, los libros terminados. Con racha si ya hay avances.
 */
@Component({
  selector: 'app-reading-activity',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [IconComponent],
  host: { class: 'block' },
  template: `
    <section class="card p-6" aria-labelledby="activity-title">
      <div class="mb-4 flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="activity-title" class="flex items-center gap-2 font-semibold">
          <span class="text-primary-600 dark:text-primary-400" aria-hidden="true">
            <app-icon name="calendar" [size]="18" />
          </span>
          Actividad anual
        </h2>
        @if (activity(); as a) {
          @if (a.since) {
            <p class="text-sm text-slate-500 dark:text-slate-400">
              Racha actual: <strong class="text-slate-800 dark:text-slate-100">{{ days(a.currentStreak) }}</strong>
              · La más larga: {{ days(a.longestStreak) }}
            </p>
          }
        }
      </div>
      <div class="overflow-x-auto">
        <div
          class="grid w-max grid-flow-col gap-[3px]"
          style="grid-template-rows: repeat(7, 12px); grid-auto-columns: 12px"
          role="img"
          [attr.aria-label]="summary()"
        >
          @for (day of cells(); track $index) {
            <div
              class="rounded-sm"
              [style.background-color]="day ? colors()[day.level] : 'transparent'"
              [attr.title]="day?.title"
            ></div>
          }
        </div>
      </div>
      <div class="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400 dark:text-slate-500">
        <div class="flex items-center gap-2">
          <span>Menos</span>
          <div class="flex gap-1" aria-hidden="true">
            @for (color of colors(); track $index) {
              <div class="h-3 w-3 rounded-sm" [style.background-color]="color"></div>
            }
          </div>
          <span>Más</span>
        </div>
        @if (failed()) {
          <p>No se pudieron cargar las páginas: se muestran los libros terminados.</p>
        } @else if (activity(); as a) {
          <p>
            @if (a.since) {
              Páginas medidas desde el {{ spanishDate(a.since) }}; antes, los libros terminados.
            } @else {
              Las páginas se miden cuando leés en la app o cargás tu avance.
            }
          </p>
        }
      </div>
    </section>
  `
})
export class ReadingActivityComponent {
  /** Los últimos 365 días con los libros terminados en cada uno. */
  readonly finishedByDay = input.required<{ date: string; count: number }[]>();
  /** null mientras se carga o si no se pudo. */
  readonly activity = input<Activity | null>(null);
  readonly failed = input(false);
  /** De «sin actividad» a la mayor. */
  readonly colors = input.required<readonly string[]>();

  /** Una celda por día en columnas de lunes a domingo; null rellena la primera semana. */
  protected readonly cells = computed((): (Cell | null)[] => {
    const days = this.finishedByDay();
    if (days.length === 0) return [];
    const reading = new Map(this.activity()?.days.map((day) => [day.date, day]));
    const offset = (dayOf(days[0].date).getDay() + 6) % 7; // 0 = lunes
    return [
      ...Array<null>(offset).fill(null),
      ...days.map((day) => cell(day.date, day.count, reading.get(day.date)))
    ];
  });

  protected readonly summary = computed(() => {
    const active = this.cells().filter((day) => day && day.level > 0).length;
    return `Mapa de actividad de los últimos 365 días: ${plural(active, 'día', 'días')} con actividad`;
  });

  protected readonly spanishDate = spanishDate;

  protected days(count: number): string {
    return plural(count, 'día', 'días');
  }
}
