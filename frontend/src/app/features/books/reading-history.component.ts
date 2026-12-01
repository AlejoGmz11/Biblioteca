import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  untracked
} from '@angular/core';
import { DatePipe, DecimalPipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { FormsModule } from '@angular/forms';
import { Observable, forkJoin } from 'rxjs';
import { BookHistory, Read, ReadPayload, ReadingEvent, ReadingSession } from '../../core/models';
import { ReadingHistoryService } from '../../core/services/reading-history.service';
import { ToastService } from '../../core/services/toast.service';
import { localDay } from '../../core/utils/local-date';
import { ConfirmDialogComponent } from '../../shared/components/confirm-dialog.component';
import { StarRatingComponent } from '../../shared/components/star-rating.component';

/** Días de avances que se muestran antes de pedir el resto. */
const DAYS_SHOWN = 10;

/** Lectura anterior que se está cargando o corrigiendo. */
interface ReadForm {
  id: number | null;
  startDate: string;
  endDate: string;
  rating: number;
  notes: string;
}

interface DayEvents {
  day: string;
  /** null si de ningún avance se saben las páginas. */
  pages: number | null;
  events: ReadingEvent[];
}

/** Los avances llegan ordenados por día: se agrupan sin reordenar. */
function byDay(events: ReadingEvent[]): DayEvents[] {
  const days: DayEvents[] = [];
  for (const event of events) {
    let day = days.at(-1);
    if (day?.day !== event.day) {
      day = { day: event.day, pages: null, events: [] };
      days.push(day);
    }
    day.events.push(event);
    if (event.pages !== null) day.pages = (day.pages ?? 0) + event.pages;
  }
  return days;
}

/** Historial de un libro: lecturas terminadas y avances. Se carga al abrirlo. */
@Component({
  selector: 'app-reading-history',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe, DecimalPipe, FormsModule, ConfirmDialogComponent, StarRatingComponent],
  host: { class: 'block' },
  template: `
    <section class="card p-5 sm:p-6" aria-labelledby="history-title">
      <div class="flex items-center justify-between gap-3">
        <h2 id="history-title" class="cat-section-label">Historial de lectura</h2>
        <button
          type="button"
          class="btn-secondary !px-3 !py-1.5 !text-[13px]"
          aria-controls="history-body"
          [attr.aria-expanded]="open()"
          (click)="toggle()"
        >{{ open() ? 'Ocultar' : 'Ver historial' }}</button>
      </div>

      @if (open()) {
        <div id="history-body" class="mt-4 space-y-6">
          @if (failed()) {
            <p class="text-sm" role="alert">
              No se pudo cargar el historial.
              <button type="button" class="font-semibold text-primary-600 underline dark:text-primary-400" (click)="load()">
                Reintentar
              </button>
            </p>
          } @else if (!history()) {
            <p class="text-sm text-slate-500" role="status">Cargando…</p>
          } @else {
            <div>
              <h3 class="mb-2 text-sm font-semibold">Lecturas terminadas</h3>
              <ul class="space-y-2" role="list">
                @for (read of history()!.reads; track read.id ?? 'current') {
                  <li class="rounded-lg bg-slate-50 px-3 py-2 text-sm dark:bg-slate-800/50">
                    <div class="flex flex-wrap items-center justify-between gap-2">
                      <p class="font-medium tabular-nums">
                        @if (read.startDate) {
                          {{ read.startDate | date:'dd MMM yyyy' }} –
                        } @else {
                          Terminado:
                        }
                        {{ read.endDate ? (read.endDate | date:'dd MMM yyyy') : 'sin fecha' }}
                      </p>
                      @if (read.current) {
                        <span class="text-xs text-slate-500 dark:text-slate-400">Lectura actual</span>
                      } @else {
                        <span class="flex gap-3 text-[13px]">
                          <button type="button" class="text-primary-600 hover:underline dark:text-primary-400" (click)="edit(read)">
                            Editar
                          </button>
                          <button type="button" class="text-red-600 hover:underline dark:text-red-400" (click)="deletingRead.set(read)">
                            Borrar
                          </button>
                        </span>
                      }
                    </div>
                    @if (read.rating) {
                      <app-star-rating [rating]="read.rating" [readonly]="true" />
                    }
                    @if (read.notes && !read.current) {
                      <p class="mt-1 whitespace-pre-line text-slate-600 dark:text-slate-300">{{ read.notes }}</p>
                    }
                  </li>
                } @empty {
                  <li class="text-sm text-slate-500 dark:text-slate-400">Todavía no registraste ninguna.</li>
                }
              </ul>

              @if (form(); as f) {
                <form class="mt-3 space-y-3 rounded-lg border border-slate-200 p-3 dark:border-slate-700" (ngSubmit)="save()">
                  <p class="text-sm font-semibold">{{ f.id === null ? 'Lectura anterior' : 'Corregir lectura' }}</p>
                  <div class="grid gap-3 sm:grid-cols-2">
                    <label class="label">
                      Inicio (opcional)
                      <input type="date" class="input mt-1" name="startDate" [max]="today"
                             [ngModel]="f.startDate" (ngModelChange)="patchForm({ startDate: $event })" />
                    </label>
                    <label class="label">
                      Fin
                      <input type="date" class="input mt-1" name="endDate" required [max]="today"
                             [ngModel]="f.endDate" (ngModelChange)="patchForm({ endDate: $event })" />
                    </label>
                  </div>
                  <div class="flex items-center gap-3">
                    <app-star-rating [rating]="f.rating" (ratingChange)="patchForm({ rating: $event })" />
                    <span class="text-[13px] text-slate-500 dark:text-slate-400">Valoración (opcional)</span>
                  </div>
                  <label class="label">
                    Notas
                    <textarea class="input mt-1" rows="2" maxlength="10000" name="notes"
                              [ngModel]="f.notes" (ngModelChange)="patchForm({ notes: $event })"></textarea>
                  </label>
                  @if (formError()) {
                    <p class="text-sm text-red-600 dark:text-red-400" role="alert">{{ formError() }}</p>
                  }
                  <div class="flex justify-end gap-2">
                    <button type="button" class="btn-secondary" (click)="form.set(null)">Cancelar</button>
                    <button type="submit" class="btn-primary" [disabled]="saving()">Guardar</button>
                  </div>
                </form>
              } @else {
                <button type="button" class="btn-secondary mt-3 !px-3 !py-1.5 !text-[13px]" (click)="add()">
                  Añadir una lectura anterior
                </button>
              }
            </div>

            <div>
              <h3 class="mb-2 text-sm font-semibold">Avances</h3>
              <ul class="space-y-1" role="list">
                @for (day of shownDays(); track day.day) {
                  <li class="text-sm">
                    <button
                      type="button"
                      class="flex w-full items-center justify-between gap-3 rounded-lg px-2 py-1.5 text-left hover:bg-slate-50 dark:hover:bg-slate-800/50"
                      [attr.aria-expanded]="expandedDay() === day.day"
                      (click)="toggleDay(day.day)"
                    >
                      <span class="tabular-nums">{{ day.day | date:'dd MMM yyyy' }}</span>
                      <span class="font-medium tabular-nums">
                        @if (day.pages !== null) {
                          {{ day.pages | number:'1.0-0' }} págs.
                        } @else {
                          Con lectura
                        }
                      </span>
                    </button>
                    @if (expandedDay() === day.day) {
                      <ul class="mb-1 ml-2 border-l border-slate-200 pl-3 dark:border-slate-700" role="list">
                        @for (event of day.events; track event.id) {
                          <li class="flex flex-wrap items-center justify-between gap-2 py-1 text-[13px] text-slate-600 dark:text-slate-300">
                            <span class="tabular-nums">
                              Del {{ event.from * 100 | number:'1.0-0' }} % al {{ event.to * 100 | number:'1.0-0' }} %
                              · {{ event.source === 'MANUAL' ? 'a mano' : 'en el lector' }}
                              @if (event.readNumber !== history()!.currentReadNumber) {
                                · lectura anterior
                              }
                            </span>
                            <button type="button" class="text-red-600 hover:underline dark:text-red-400" (click)="deletingEvent.set(event)">
                              Borrar
                            </button>
                          </li>
                        }
                      </ul>
                    }
                  </li>
                } @empty {
                  <li class="text-sm text-slate-500 dark:text-slate-400">
                    Se anotan cuando leés en la app o cargás tu página.
                  </li>
                }
              </ul>
              @if (days().length > shownDays().length) {
                <button type="button" class="mt-2 text-[13px] text-primary-600 hover:underline dark:text-primary-400" (click)="allDays.set(true)">
                  Ver los {{ days().length }} días
                </button>
              }
            </div>
          }
        </div>
      }
    </section>

    <app-confirm-dialog
      [open]="!!deletingRead()"
      title="Borrar lectura"
      message="Deja de contar en tus estadísticas. No se puede deshacer."
      confirmLabel="Borrar"
      (confirmed)="confirmDeleteRead()"
      (cancelled)="deletingRead.set(null)"
    />
    <app-confirm-dialog
      [open]="!!deletingEvent()"
      title="Borrar avance"
      message="Esas páginas dejan de contar en tu actividad. No se puede deshacer."
      confirmLabel="Borrar"
      (confirmed)="confirmDeleteEvent()"
      (cancelled)="deletingEvent.set(null)"
    />
  `
})
export class ReadingHistoryComponent {
  private readonly service = inject(ReadingHistoryService);
  private readonly toast = inject(ToastService);

  readonly bookId = input.required<number>();
  /** La lectura actual: cuando avanza o cambia, el historial se vuelve a cargar. */
  readonly session = input<ReadingSession | null>(null);
  /** Cambió algo que puede afectar a la ficha (la valoración sigue a las lecturas). */
  readonly changed = output<void>();

  protected readonly today = localDay();
  protected readonly open = signal(false);
  protected readonly history = signal<BookHistory | null>(null);
  private readonly events = signal<ReadingEvent[]>([]);
  protected readonly failed = signal(false);
  protected readonly form = signal<ReadForm | null>(null);
  protected readonly formError = signal<string | null>(null);
  protected readonly saving = signal(false);
  protected readonly deletingRead = signal<Read | null>(null);
  protected readonly deletingEvent = signal<ReadingEvent | null>(null);
  protected readonly expandedDay = signal<string | null>(null);
  protected readonly allDays = signal(false);

  protected readonly days = computed(() => byDay(this.events()));
  protected readonly shownDays = computed(() => (this.allDays() ? this.days() : this.days().slice(0, DAYS_SHOWN)));

  private readonly readingKey = computed(() => {
    const s = this.session();
    return s ? [s.status, s.readNumber, s.endDate, s.progress, s.currentPage].join('|') : '';
  });

  constructor() {
    effect(() => {
      this.readingKey();
      untracked(() => {
        if (this.open()) this.load();
      });
    });
  }

  protected toggle(): void {
    this.open.update((open) => !open);
    if (this.open()) this.load();
  }

  protected load(): void {
    const bookId = this.bookId();
    this.failed.set(false);
    forkJoin({ history: this.service.history(bookId), events: this.service.events(bookId) }).subscribe({
      next: ({ history, events }) => {
        this.history.set(history);
        this.events.set(events);
      },
      error: () => this.failed.set(true)
    });
  }

  protected toggleDay(day: string): void {
    this.expandedDay.update((current) => (current === day ? null : day));
  }

  protected add(): void {
    this.formError.set(null);
    this.form.set({ id: null, startDate: '', endDate: '', rating: 0, notes: '' });
  }

  protected edit(read: Read): void {
    this.formError.set(null);
    this.form.set({
      id: read.id,
      startDate: read.startDate ?? '',
      endDate: read.endDate ?? '',
      rating: read.rating ?? 0,
      notes: read.notes ?? ''
    });
  }

  protected patchForm(change: Partial<ReadForm>): void {
    this.form.update((form) => form && { ...form, ...change });
  }

  protected save(): void {
    const form = this.form();
    if (!form || this.saving()) return;
    const problem = !form.endDate
      ? 'Indicá cuándo terminaste esa lectura'
      : form.startDate && form.startDate > form.endDate
        ? 'La fecha de inicio no puede ser posterior a la de fin'
        : null;
    this.formError.set(problem);
    if (problem) return;

    const read: ReadPayload = {
      startDate: form.startDate || null,
      endDate: form.endDate,
      rating: form.rating || null,
      notes: form.notes.trim() || null
    };
    this.saving.set(true);
    const request: Observable<Read> =
      form.id === null
        ? this.service.addRead(this.bookId(), read)
        : this.service.updateRead(this.bookId(), form.id, read);
    request.subscribe({
      next: () => {
        this.saving.set(false);
        this.form.set(null);
        this.afterChange();
      },
      error: (error: HttpErrorResponse) => {
        this.saving.set(false);
        this.formError.set(error.error?.message ?? 'No se pudo guardar la lectura');
      }
    });
  }

  protected confirmDeleteRead(): void {
    const read = this.deletingRead();
    this.deletingRead.set(null);
    if (read?.id == null) return;
    this.remove(this.service.deleteRead(this.bookId(), read.id), 'No se pudo borrar la lectura');
  }

  protected confirmDeleteEvent(): void {
    const event = this.deletingEvent();
    this.deletingEvent.set(null);
    if (!event) return;
    this.remove(this.service.deleteEvent(event.id), 'No se pudo borrar el avance');
  }

  private remove(request: Observable<void>, failure: string): void {
    request.subscribe({
      next: () => this.afterChange(),
      error: () => this.toast.error(failure)
    });
  }

  private afterChange(): void {
    this.load();
    this.changed.emit();
  }
}
