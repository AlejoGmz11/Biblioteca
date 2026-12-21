import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  NgZone,
  afterNextRender,
  inject,
  input,
  signal
} from '@angular/core';
import { IconComponent } from '../../shared/components/icon.component';
import { BOOK_QUOTES } from './book-quotes';

export const QUOTE_INTERVAL_MS = 10_000;

/**
 * Libro abierto compartido por las pantallas de acceso: a la izquierda una frase que va
 * cambiando y a la derecha, en la página que «se pasa», el formulario proyectado.
 */
@Component({
  selector: 'app-auth-book',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [IconComponent],
  host: { class: 'block' },
  styles: `
    @media (prefers-reduced-motion: no-preference) {
      .page-turn {
        transform-origin: left center;
        animation: page-turn 0.5s ease-out;
      }
    }

    @keyframes page-turn {
      from {
        transform: perspective(100rem) rotateY(-30deg);
        opacity: 0;
      }
    }
  `,
  template: `
    <div class="fixed inset-0 -z-10" aria-hidden="true">
      <img src="/images/bg-auth.jpg" alt="" class="h-full w-full object-cover" />
      <div
        class="absolute inset-0 bg-gradient-to-b from-charcoal-brown/80 via-dark-walnut/70 to-charcoal-brown/90"
      ></div>
    </div>

    <section class="mx-auto max-w-4xl md:mt-12" aria-labelledby="auth-title">
      <div class="rounded-2xl bg-saddle-brown p-2 shadow-2xl dark:bg-dark-walnut">
        <div class="grid overflow-hidden rounded-lg md:grid-cols-2">
          <aside
            class="flex flex-col gap-4 border-b-2 border-slate-200 bg-slate-100 p-6 md:border-b-0 md:border-r-2 md:p-10 dark:border-slate-800 dark:bg-slate-950"
            aria-label="Frases de libros"
          >
            <!-- Todas las frases comparten celda: la altura es la de la más larga y la página no salta -->
            <div class="grid flex-1 items-center" [attr.aria-live]="paused() ? 'polite' : 'off'">
              @for (quote of quotes; track quote.work; let i = $index) {
                <figure
                  class="flex flex-col gap-4 font-serif transition-all duration-300 [grid-area:1/1] motion-reduce:transition-none"
                  [class.delay-300]="i === index()"
                  [class.invisible]="i !== index()"
                  [class.opacity-0]="i !== index()"
                >
                  <p class="hidden text-center text-xs text-slate-500 md:block dark:text-slate-400">
                    Capítulo {{ quote.chapter }}
                  </p>
                  <blockquote
                    class="text-lg leading-relaxed text-slate-800 first-letter:float-left first-letter:mr-1 first-letter:text-5xl first-letter:leading-none first-letter:text-primary-600 md:text-xl md:leading-loose dark:text-slate-200 dark:first-letter:text-primary-300"
                  >
                    {{ quote.text }}
                  </blockquote>
                  <figcaption class="text-right text-xs text-slate-500 dark:text-slate-400">
                    <cite>{{ quote.work }}</cite> · {{ quote.author }}
                  </figcaption>
                </figure>
              }
            </div>

            <div class="flex justify-center gap-1">
              <button
                type="button"
                class="icon-btn"
                (click)="togglePause()"
                [attr.aria-label]="paused() ? 'Reanudar las frases' : 'Pausar las frases'"
              >
                <app-icon [name]="paused() ? 'play' : 'pause'" [size]="16" />
              </button>
              <button type="button" class="icon-btn" (click)="next()" aria-label="Otra frase">
                <app-icon name="chevron-right" [size]="16" />
              </button>
            </div>
          </aside>

          <div class="page-turn relative bg-white p-6 md:p-10 dark:bg-slate-900">
            <span
              class="absolute right-8 top-0 h-12 w-4 bg-dusty-olive [clip-path:polygon(0_0,100%_0,100%_100%,50%_80%,0_100%)]"
              aria-hidden="true"
            ></span>
            <h1
              id="auth-title"
              class="mb-4 pr-12 font-serif text-2xl text-slate-900 md:text-3xl dark:text-slate-100"
            >
              {{ heading() }}
            </h1>
            <ng-content />
          </div>
        </div>
      </div>
    </section>
  `
})
export class AuthBookComponent {
  readonly heading = input.required<string>();

  protected readonly quotes = BOOK_QUOTES;
  /** -1 hasta estar en el navegador: el SSR no elige frase y así no se ve un cambio al hidratar. */
  protected readonly index = signal(-1);
  protected readonly paused = signal(false);

  private readonly zone = inject(NgZone);
  private timer?: ReturnType<typeof setInterval>;

  constructor() {
    afterNextRender(() => {
      this.index.set(Math.floor(Math.random() * this.quotes.length));
      this.paused.set(window.matchMedia('(prefers-reduced-motion: reduce)').matches);
      this.schedule();
    });
    inject(DestroyRef).onDestroy(() => clearInterval(this.timer));
  }

  next(): void {
    this.advance();
    this.schedule();
  }

  togglePause(): void {
    this.paused.update((paused) => !paused);
    this.schedule();
  }

  private advance(): void {
    this.index.update((i) => (i + 1) % this.quotes.length);
  }

  private schedule(): void {
    clearInterval(this.timer);
    if (this.paused()) return;
    // Fuera de la zona: un intervalo dentro impediría que la app se diera por estable
    this.zone.runOutsideAngular(() => {
      this.timer = setInterval(() => this.advance(), QUOTE_INTERVAL_MS);
    });
  }
}
