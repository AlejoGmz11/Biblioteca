import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Saga } from '../../core/models';
import { SagaService } from '../../core/services/saga.service';
import { SeoService } from '../../core/services/seo.service';
import { sagaKind } from '../../core/utils/saga-progress';
import { IconComponent } from '../../shared/components/icon.component';
import { SagaCoversComponent } from './saga-covers.component';
import { SagaProgressComponent } from './saga-progress.component';

/** Las sagas, trilogías y bilogías del usuario con cómo va cada una. */
@Component({
  selector: 'app-sagas-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, IconComponent, SagaCoversComponent, SagaProgressComponent],
  template: `
    <section aria-labelledby="sagas-title">
      <div class="mb-5 flex items-center gap-3">
        <span
          class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary-100 text-primary-700
                 dark:bg-primary-900/50 dark:text-primary-300"
          aria-hidden="true"
        >
          <app-icon name="books" [size]="20" />
        </span>
        <div>
          <h1 id="sagas-title" class="font-serif text-2xl font-bold">Sagas</h1>
          <p class="text-sm text-slate-500 dark:text-slate-400">Cómo vas con cada trilogía, bilogía o saga</p>
        </div>
      </div>

      @if (error()) {
        <div class="card p-6 text-center" role="alert">
          <p class="font-medium">No se pudieron cargar las sagas</p>
          <button type="button" class="btn-primary mt-4" (click)="load()">Reintentar</button>
        </div>
      } @else if (sagas() === null) {
        <div class="grid gap-4 sm:grid-cols-2 xl:grid-cols-3" role="status" aria-label="Cargando sagas…">
          @for (placeholder of [1, 2, 3]; track placeholder) {
            <div class="card h-36 animate-pulse bg-slate-100 dark:bg-slate-800"></div>
          }
        </div>
      } @else if (sagas()!.length === 0) {
        <div class="card p-8 text-center">
          <p class="font-semibold">Todavía no tenés sagas</p>
          <p class="mx-auto mt-1 max-w-md text-sm text-slate-500 dark:text-slate-400">
            Al cargar un libro, escribí el nombre de su saga y su número: acá vas a ver cuánto llevás leído de cada una.
          </p>
          <a routerLink="/books/new" class="btn-primary mt-4">Añadir un libro</a>
        </div>
      } @else {
        <ul class="grid gap-4 sm:grid-cols-2 xl:grid-cols-3" role="list">
          @for (saga of sagas(); track saga.id) {
            <li class="min-w-0">
              <a
                [routerLink]="['/sagas', saga.id]"
                class="card flex h-full gap-4 p-4 transition-shadow hover:shadow-md"
              >
                <app-saga-covers [covers]="saga.covers" />
                <div class="min-w-0 flex-1">
                  <p class="text-xs font-semibold uppercase tracking-wide text-primary-600 dark:text-primary-400">
                    {{ kind(saga) }}
                  </p>
                  <h2 class="truncate font-serif text-lg font-semibold">{{ saga.name }}</h2>
                  <app-saga-progress [saga]="saga" class="mt-2" />
                </div>
              </a>
            </li>
          }
        </ul>
      }
    </section>
  `
})
export class SagasPage {
  private readonly service = inject(SagaService);

  /** null mientras carga. */
  protected readonly sagas = signal<Saga[] | null>(null);
  protected readonly error = signal(false);
  protected readonly kind = sagaKind;

  constructor() {
    inject(SeoService).apply({
      title: 'Sagas — MyLibrary',
      description: 'Tus sagas, trilogías y bilogías, con lo que llevás leído de cada una.',
      path: '/sagas'
    });
    this.load();
  }

  protected load(): void {
    this.error.set(false);
    this.service.list().subscribe({
      next: (sagas) => this.sagas.set(sagas),
      error: () => this.error.set(true)
    });
  }
}
