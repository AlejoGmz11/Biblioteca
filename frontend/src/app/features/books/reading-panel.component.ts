import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  computed,
  inject,
  input,
  output,
  signal,
  viewChild
} from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { Book, ReadingSession, ReadingStatus, SessionPatch } from '../../core/models';
import { BookService } from '../../core/services/book.service';
import { ReadingHistoryService } from '../../core/services/reading-history.service';
import { ToastService } from '../../core/services/toast.service';
import { localDay } from '../../core/utils/local-date';
import { readingFraction, readingPercent } from '../../core/utils/reading-progress';
import { Choice, ChoiceDialogComponent } from '../../shared/components/choice-dialog.component';
import { IconComponent } from '../../shared/components/icon.component';
import { ReadingStatusLabelPipe } from '../../shared/pipes/reading-status-label.pipe';

const DAY_MS = 86_400_000;
/** Hasta cuántos días atrás admite el servidor un avance. */
const MAX_DAYS_BACK = 90;

/** Día de calendario (sin zona horaria) de una fecha ISO `YYYY-MM-DD…`. */
function dayNumber(iso: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  return m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) / DAY_MS : null;
}

/** Lo que se pregunta antes de aplicar un cambio. */
type Question =
  | { kind: 'reread'; onChanged?: () => void }
  | { kind: 'pending' }
  | { kind: 'remaining'; onChanged?: () => void }
  | { kind: 'first-progress'; patch: SessionPatch }
  | { kind: 'open-again' };

const QUESTIONS: Record<Question['kind'], { title: string; message: string; choices: Choice[] }> = {
  reread: {
    title: 'Este libro está terminado',
    message:
      '¿Vas a leerlo otra vez o estaba mal marcado? Si volvés a leerlo, la lectura terminada queda en el historial.',
    choices: [
      { id: 'mistake', label: 'Fue un error' },
      { id: 'restart', label: 'Volver a leer', primary: true }
    ]
  },
  pending: {
    title: 'Pasar a pendiente',
    message: 'Se borran las fechas y la posición de la lectura actual. El historial se conserva.',
    choices: [{ id: 'pending', label: 'Pasar a pendiente', primary: true }]
  },
  remaining: {
    title: 'Marcar como terminado',
    message: '¿Sumamos a tu actividad de hoy lo que te faltaba leer?',
    choices: [
      { id: 'finish', label: 'No, solo terminarlo' },
      { id: 'count', label: 'Sí, sumarlo', primary: true }
    ]
  },
  'first-progress': {
    title: '¿Cuenta como leído?',
    message: 'Es el primer avance de esta lectura. ¿Lo leíste o solo querés marcar por dónde vas?',
    choices: [
      { id: 'mark', label: 'Solo marcar por dónde voy' },
      { id: 'count', label: 'Sí, lo leí', primary: true }
    ]
  },
  'open-again': {
    title: 'Leer de nuevo',
    message: '¿Empezás otra lectura desde el principio o solo querés abrir el libro?',
    choices: [
      { id: 'open', label: 'Solo abrirlo' },
      { id: 'restart', label: 'Empezar otra lectura', primary: true }
    ]
  }
};

/** «Mi lectura» en la ficha: estado, avance cargado a mano y fechas. */
@Component({
  selector: 'app-reading-panel',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe, FormsModule, ChoiceDialogComponent, IconComponent, ReadingStatusLabelPipe],
  host: { class: 'block' },
  template: `
    @if (book(); as b) {
      @if (b.session; as session) {
        <section class="card p-5 sm:p-6" aria-labelledby="reading-title">
          <h2 id="reading-title" class="cat-section-label mb-3">Mi lectura</h2>

          <div class="flex flex-wrap items-center gap-2.5">
            <div
              class="inline-flex gap-0.5 rounded-[10px] bg-slate-100 p-[3px] dark:bg-slate-800"
              role="group"
              aria-label="Cambiar estado de lectura"
            >
              @for (status of statuses; track status) {
                <button
                  type="button"
                  [class]="statusButtonClass(status, session.status)"
                  [attr.aria-pressed]="session.status === status"
                  (click)="changeStatus(status)"
                >{{ status | readingStatusLabel }}</button>
              }
            </div>
            @if (session.status === 'FINISHED') {
              <button type="button" class="btn-secondary !px-3 !py-1.5 !text-[13px]" (click)="restart()">
                Volver a leer
              </button>
            }
          </div>

          <div class="mt-4 space-y-4" aria-live="polite">
            @if (session.status === 'READING') {
              <div>
                @if (usesPages()) {
                  <label class="label" for="current-page">Página actual</label>
                  <div class="flex items-center gap-2">
                    <button
                      type="button"
                      class="btn-secondary !h-9 !w-9 !p-0"
                      aria-label="Una página menos"
                      [disabled]="saving() || (session.currentPage ?? 0) <= 0"
                      (click)="stepPage(-1)"
                    ><app-icon name="minus" [size]="14" /></button>
                    <input
                      #progressInput
                      id="current-page"
                      type="number"
                      class="input !w-24 text-center font-semibold tabular-nums"
                      min="0"
                      [max]="b.pages"
                      [ngModel]="session.currentPage"
                      (change)="updatePage($event)"
                    />
                    <button
                      type="button"
                      class="btn-secondary !h-9 !w-9 !p-0"
                      aria-label="Una página más"
                      [disabled]="saving() || (session.currentPage ?? 0) >= b.pages!"
                      (click)="stepPage(1)"
                    ><app-icon name="plus" [size]="14" /></button>
                    <span class="text-sm text-slate-500 dark:text-slate-400">de {{ b.pages }}</span>
                  </div>
                } @else {
                  <label class="label" for="current-percent">Avance (%)</label>
                  <div class="flex items-center gap-2">
                    <input
                      #progressInput
                      id="current-percent"
                      type="number"
                      class="input !w-24 text-center font-semibold tabular-nums"
                      min="0"
                      max="100"
                      [ngModel]="percent()"
                      (change)="updatePercent($event)"
                    />
                    <span class="text-sm text-slate-500 dark:text-slate-400">%</span>
                  </div>
                }
                <div class="mt-2.5 flex flex-wrap items-center gap-2 text-[13px] text-slate-500 dark:text-slate-400">
                  <label for="progress-date">Leído el</label>
                  <input
                    id="progress-date"
                    type="date"
                    class="input !w-auto !py-1 !text-[13px]"
                    [min]="minDate"
                    [max]="today"
                    [ngModel]="date()"
                    (ngModelChange)="date.set($event)"
                  />
                </div>
              </div>
            }

            @if (session.status === 'PENDING') {
              <p class="text-sm text-slate-500 dark:text-slate-400">
                Todavía no empezaste este libro. Al marcarlo como «Leyendo» se guarda la fecha de inicio.
              </p>
            }

            @let days = daysReading();
            @if (session.startDate || session.endDate) {
              <div class="flex flex-wrap gap-2.5 text-sm">
                @if (session.startDate) {
                  <div class="min-w-28 flex-1 rounded-lg bg-slate-50 px-3 py-2 dark:bg-slate-800/50">
                    <p class="text-xs text-slate-400">Inicio</p>
                    <p class="font-semibold tabular-nums">{{ session.startDate | date:'mediumDate' }}</p>
                  </div>
                }
                @if (session.endDate) {
                  <div class="min-w-28 flex-1 rounded-lg bg-slate-50 px-3 py-2 dark:bg-slate-800/50">
                    <p class="text-xs text-slate-400">Fin</p>
                    <p class="font-semibold tabular-nums">{{ session.endDate | date:'mediumDate' }}</p>
                  </div>
                }
                @if (days !== null) {
                  <div class="min-w-28 flex-1 rounded-lg bg-slate-50 px-3 py-2 dark:bg-slate-800/50">
                    <p class="text-xs text-slate-400">{{ session.status === 'FINISHED' ? 'Duración' : 'Llevas' }}</p>
                    <p class="font-semibold tabular-nums">{{ daysLabel(days, session.status) }}</p>
                  </div>
                }
              </div>
            }
          </div>
        </section>
      }
    }

    @let view = dialog();
    <app-choice-dialog
      [open]="!!view"
      [title]="view?.title ?? ''"
      [message]="view?.message ?? ''"
      [choices]="view?.choices ?? []"
      (chosen)="answer($event)"
      (cancelled)="cancel()"
    />
  `
})
export class ReadingPanelComponent {
  private readonly bookService = inject(BookService);
  private readonly history = inject(ReadingHistoryService);
  private readonly router = inject(Router);
  private readonly toast = inject(ToastService);

  readonly book = input.required<Book>();
  readonly sessionChange = output<ReadingSession>();

  protected readonly statuses: ReadingStatus[] = ['PENDING', 'READING', 'FINISHED'];
  protected readonly saving = signal(false);
  protected readonly today = localDay();
  protected readonly minDate = localDay(new Date(Date.now() - MAX_DAYS_BACK * DAY_MS));
  /** Fecha con la que se anota el avance cargado a mano. */
  protected readonly date = signal(this.today);

  private readonly question = signal<Question | null>(null);
  protected readonly dialog = computed(() => {
    const question = this.question();
    return question ? QUESTIONS[question.kind] : null;
  });

  private readonly progressInput = viewChild<ElementRef<HTMLInputElement>>('progressInput');

  /** Los audiolibros y los libros sin cantidad de páginas avanzan por porcentaje. */
  protected readonly usesPages = computed(() => !!this.book().pages && this.book().type !== 'AUDIOBOOK');
  protected readonly percent = computed(() => readingPercent(this.book()));

  /** Días de lectura: hasta hoy si está leyéndose, hasta la fecha de fin si terminó. */
  protected readonly daysReading = computed((): number | null => {
    const session = this.book().session;
    const start = session?.startDate ? dayNumber(session.startDate) : null;
    if (start === null) return null;
    const end = dayNumber(session?.status === 'FINISHED' && session.endDate ? session.endDate : localDay());
    if (end === null || end < start) return null;
    return end - start;
  });

  protected statusButtonClass(status: ReadingStatus, current: ReadingStatus): string {
    const base = 'touch-target rounded-lg px-3.5 py-1.5 text-[13px] font-medium transition-colors';
    if (status !== current) {
      return `${base} text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white`;
    }
    switch (status) {
      case 'READING':
        return `${base} bg-toffee-brown text-white shadow-sm`;
      case 'FINISHED':
        return `${base} bg-dusty-olive text-white shadow-sm`;
      default:
        return `${base} bg-white text-slate-900 shadow-sm dark:bg-slate-600 dark:text-white`;
    }
  }

  protected daysLabel(days: number, status: ReadingStatus): string {
    if (days === 0 && status !== 'FINISHED') return 'Desde hoy';
    const shown = Math.max(1, days);
    return shown === 1 ? '1 día' : `${shown} días`;
  }

  /** Cambia el estado, preguntando antes lo que haga falta. */
  changeStatus(status: ReadingStatus, onChanged?: () => void): void {
    const session = this.book().session;
    if (!session || session.status === status) return;

    if (status === 'PENDING') {
      this.question.set({ kind: 'pending' });
      return;
    }
    if (session.status === 'FINISHED' && status === 'READING') {
      this.question.set({ kind: 'reread', onChanged });
      return;
    }
    const fraction = readingFraction(this.book());
    if (session.status === 'READING' && status === 'FINISHED' && fraction !== null && fraction < 1) {
      this.question.set({ kind: 'remaining', onChanged });
      return;
    }
    this.setStatus({ status }, onChanged);
  }

  /** Para un libro ya terminado: empezar otra lectura o solo abrirlo. */
  openAgain(): void {
    this.question.set({ kind: 'open-again' });
  }

  focusProgress(): void {
    const input = this.progressInput()?.nativeElement;
    input?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    input?.focus({ preventScroll: true });
  }

  protected restart(onDone?: () => void): void {
    this.history.restart(this.book().id).subscribe({
      next: (session) => {
        this.sessionChange.emit(session);
        this.toast.success('Empezaste una nueva lectura');
        onDone?.();
      },
      error: () => this.toast.error('No se pudo empezar una nueva lectura')
    });
  }

  protected answer(choice: string): void {
    const question = this.question();
    this.question.set(null);
    switch (question?.kind) {
      case 'pending':
        this.setStatus({ status: 'PENDING' });
        break;
      case 'reread':
        if (choice === 'restart') this.restart(question.onChanged);
        else this.setStatus({ status: 'READING' }, question.onChanged);
        break;
      case 'remaining':
        this.setStatus({ status: 'FINISHED', countPages: choice === 'count' }, question.onChanged);
        break;
      case 'first-progress':
        this.send({ ...question.patch, countPages: choice === 'count' });
        break;
      case 'open-again':
        if (choice === 'restart') this.restart(() => this.openReader());
        else this.openReader();
        break;
    }
  }

  protected cancel(): void {
    if (this.question()?.kind === 'first-progress') this.showSavedProgress();
    this.question.set(null);
  }

  protected stepPage(delta: number): void {
    const { session, pages } = this.book();
    if (!session || this.saving()) return;
    const page = session.currentPage ?? 0;
    const next = Math.min(pages ?? Number.MAX_SAFE_INTEGER, Math.max(0, page + delta));
    if (next !== page) this.saveProgress({ currentPage: next });
  }

  protected updatePage(event: Event): void {
    const page = this.typed(event, this.book().pages ?? Number.MAX_SAFE_INTEGER);
    if (page !== null) this.saveProgress({ currentPage: page });
  }

  protected updatePercent(event: Event): void {
    const percent = this.typed(event, 100);
    if (percent !== null) this.saveProgress({ progress: percent / 100 });
  }

  /** El número escrito, entre 0 y `max`; null (y se repone el guardado) si no hay ninguno. */
  private typed(event: Event, max: number): number | null {
    const text = (event.target as HTMLInputElement).value;
    if (text === '' || !Number.isFinite(Number(text))) {
      this.showSavedProgress();
      return null;
    }
    return Math.round(Math.min(max, Math.max(0, Number(text))));
  }

  private showSavedProgress(): void {
    const input = this.progressInput()?.nativeElement;
    const saved = this.usesPages() ? this.book().session?.currentPage : this.percent();
    if (input) input.value = saved == null ? '' : String(saved);
  }

  private saveProgress(change: SessionPatch): void {
    const session = this.book().session;
    if (!session) return;
    const patch = { ...change, localDate: this.date() || localDay() };
    // En el primer avance de una lectura no se sabe si se leyó o solo se marca el sitio
    if (session.progress == null && !session.currentPage) {
      this.question.set({ kind: 'first-progress', patch });
      return;
    }
    this.send({ ...patch, countPages: true });
  }

  private send(patch: SessionPatch): void {
    this.saving.set(true);
    this.bookService.updateSession(this.book().id, patch).subscribe({
      next: (session) => {
        this.saving.set(false);
        this.sessionChange.emit(session);
      },
      error: () => {
        this.saving.set(false);
        this.showSavedProgress();
        this.toast.error('No se pudo guardar el cambio');
      }
    });
  }

  private setStatus(patch: SessionPatch, onChanged?: () => void): void {
    this.bookService.updateSession(this.book().id, { ...patch, localDate: localDay() }).subscribe({
      next: (session) => {
        this.sessionChange.emit(session);
        this.toast.success('Estado actualizado');
        onChanged?.();
      },
      error: () => this.toast.error('No se pudo actualizar el estado')
    });
  }

  private openReader(): void {
    void this.router.navigate(['/books', this.book().id, 'read']);
  }
}
