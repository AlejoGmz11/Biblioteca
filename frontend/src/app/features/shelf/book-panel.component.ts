import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  afterNextRender,
  computed,
  input,
  output,
  viewChild
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { ShelfBook } from '../../core/models';
import { StarRatingComponent } from '../../shared/components/star-rating.component';

const dateFormat = new Intl.DateTimeFormat('es-AR', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC'
});

/** Datos del libro que se está mirando: a la izquierda en pantallas anchas, abajo en las angostas. */
@Component({
  selector: 'app-shelf-book-panel',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, StarRatingComponent],
  host: {
    class:
      'absolute inset-x-0 bottom-0 max-h-[42%] overflow-y-auto bg-black/75 p-5 backdrop-blur ' +
      'md:inset-x-auto md:bottom-auto md:left-4 md:top-1/2 md:max-h-[80%] md:w-80 md:-translate-y-1/2 md:rounded-2xl',
    role: 'dialog',
    'aria-labelledby': 'shelf-book-title'
  },
  template: `
    <h2 id="shelf-book-title" class="font-serif text-2xl leading-tight text-amber-100">{{ book().title }}</h2>
    <p class="mt-1 text-amber-50/80">{{ book().author }}</p>
    @if (book().sagaName) {
      <p class="mt-1 text-sm text-amber-200/70">
        {{ book().sagaName }}{{ book().sagaOrder ? ' · libro ' + book().sagaOrder : '' }}
      </p>
    }

    @if (book().categories.length) {
      <ul class="mt-3 flex flex-wrap gap-2" aria-label="Categorías">
        @for (category of book().categories; track category.name) {
          <li class="rounded-full border border-amber-200/30 px-2.5 py-0.5 text-xs">{{ category.name }}</li>
        }
      </ul>
    }

    <dl class="mt-4 grid grid-cols-[auto_1fr] items-center gap-x-4 gap-y-2 text-sm">
      <dt class="text-amber-50/60">Valoración</dt>
      <dd>
        @if (book().rating; as rating) {
          <app-star-rating [rating]="rating" [readonly]="true" label="Tu valoración" />
        } @else {
          Sin valoración
        }
      </dd>
      @if (finished(); as date) {
        <dt class="text-amber-50/60">Terminado</dt>
        <dd>{{ date }}</dd>
      }
      @if (book().pages) {
        <dt class="text-amber-50/60">Páginas</dt>
        <dd>{{ book().pages }}</dd>
      }
    </dl>

    <div class="mt-5 flex flex-wrap gap-3">
      <a [routerLink]="['/books', book().id]" class="btn-primary">Ver ficha</a>
      <button #closeButton type="button" class="btn-secondary" (click)="closed.emit()">Volver al estante</button>
    </div>
    <p class="mt-4 text-xs text-amber-50/50">Arrastrá para girarlo · rueda para acercar · Esc para volver</p>
  `
})
export class ShelfBookPanelComponent {
  readonly book = input.required<ShelfBook>();
  readonly closed = output<void>();

  protected readonly finished = computed(() => {
    const date = this.book().endDate;
    return date ? dateFormat.format(new Date(date)) : null;
  });

  private readonly closeButton = viewChild.required<ElementRef<HTMLButtonElement>>('closeButton');

  constructor() {
    // El foco pasa al panel para poder cerrarlo con el teclado.
    afterNextRender(() => this.closeButton().nativeElement.focus({ preventScroll: true }));
  }
}
