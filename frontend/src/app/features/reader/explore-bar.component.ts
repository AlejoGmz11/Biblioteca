import { ChangeDetectionStrategy, Component, output } from '@angular/core';

/**
 * Aviso del modo exploración: se está mirando un resultado de la búsqueda y eso todavía no cuenta
 * como lectura ni cambia el lugar guardado. Flota sobre la página, como los demás avisos del
 * lector: si ocupara sitio, el libro se volvería a maquetar.
 */
@Component({
  selector: 'app-explore-bar',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'pointer-events-none absolute inset-x-0 bottom-3 z-10 flex justify-center px-3' },
  template: `
    <div
      class="pointer-events-auto flex flex-wrap items-center justify-center gap-x-2 gap-y-1 rounded-xl border border-slate-200
             bg-white py-1.5 pl-3 pr-1.5 text-sm shadow-lg dark:border-slate-700 dark:bg-slate-800"
      role="group"
      aria-label="Resultado de la búsqueda"
    >
      <p role="status">Estás mirando un resultado.</p>
      <button
        type="button"
        class="shrink-0 rounded-lg px-2 py-1 font-semibold text-primary-700 hover:bg-primary-50
               dark:text-primary-200 dark:hover:bg-primary-900/30"
        (click)="back.emit()"
      >
        Volver a donde estabas
      </button>
      <button
        type="button"
        class="shrink-0 rounded-lg px-2 py-1 font-semibold text-primary-700 hover:bg-primary-50
               dark:text-primary-200 dark:hover:bg-primary-900/30"
        (click)="stay.emit()"
      >
        Seguir leyendo aquí
      </button>
    </div>
  `
})
export class ExploreBarComponent {
  readonly back = output<void>();
  readonly stay = output<void>();
}
