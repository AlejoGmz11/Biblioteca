import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Saga } from '../../core/models';
import { isInProgress } from '../../core/utils/saga-progress';
import { SagaCoversComponent } from '../sagas/saga-covers.component';
import { SagaProgressComponent } from '../sagas/saga-progress.component';

/** Cuántas sagas se muestran como máximo. */
const SHOWN = 3;

/** Orden de las sagas empezadas: primero las que se están leyendo y al final a las que les falta un libro. */
const RANK: Record<string, number> = { CONTINUE: 0, NEXT: 1, MISSING: 2 };

/** «Seguí tus sagas»: las empezadas y sin terminar, con lo que sigue en cada una. */
@Component({
  selector: 'app-continue-sagas',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, SagaCoversComponent, SagaProgressComponent],
  host: { class: 'block' },
  template: `
    @if (shown().length > 0) {
      <section aria-labelledby="continue-sagas-title">
        <div class="mt-6 flex items-center gap-3">
          <h2 id="continue-sagas-title"
              class="text-xs font-semibold uppercase tracking-[0.14em] text-slate-500 dark:text-slate-400">
            Seguí tus sagas
          </h2>
          <div class="flex-1 border-t border-slate-200 dark:border-slate-700"></div>
          <a routerLink="/sagas" class="text-xs font-medium text-primary-600 hover:underline dark:text-primary-400">
            Ver todas
          </a>
        </div>
        <ul class="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3" role="list">
          @for (saga of shown(); track saga.id) {
            <li>
              <a [routerLink]="['/sagas', saga.id]" class="card flex h-full gap-3 p-4 transition-shadow hover:shadow-md">
                <app-saga-covers [covers]="saga.covers" [size]="40" />
                <div class="min-w-0 flex-1">
                  <p class="truncate font-serif text-base font-semibold">{{ saga.name }}</p>
                  <app-saga-progress [saga]="saga" class="mt-1.5" />
                </div>
              </a>
            </li>
          }
        </ul>
      </section>
    }
  `
})
export class ContinueSagasComponent {
  readonly sagas = input.required<Saga[]>();

  protected readonly shown = computed(() =>
    this.sagas()
      .filter(isInProgress)
      // Estable: a igual rango, el orden alfabético que trae la API
      .sort((a, b) => RANK[a.nextBook!.kind] - RANK[b.nextBook!.kind])
      .slice(0, SHOWN)
  );
}
