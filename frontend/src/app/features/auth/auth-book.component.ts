import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  NgZone,
  ViewEncapsulation,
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
  host: { class: '-my-6 block' },
  encapsulation: ViewEncapsulation.None,
  styleUrl: './auth-book.component.css',
  template: `
    <div class="fixed inset-0 -z-10" aria-hidden="true">
      <img src="/images/bg-auth.jpg" alt="" class="h-full w-full object-cover" />
      <div
        class="absolute inset-0 bg-gradient-to-b from-charcoal-brown/85 via-dark-walnut/75 to-charcoal-brown/95"
      ></div>
    </div>

    <section class="book-stage" aria-labelledby="auth-title">
      <div class="book">
        <div class="book-cover">
          <div class="book-block">
            <aside class="book-page book-page--left" aria-label="Frases de libros">
              <p class="book-runhead hidden md:block">MyLibrary</p>

              <div class="book-body">
                <div class="book-rule" aria-hidden="true">❦</div>
                <!-- Todas las frases comparten celda: la altura es la de la más larga y la página no salta -->
                <div class="grid items-center" [attr.aria-live]="paused() ? 'polite' : 'off'">
                  @for (quote of quotes; track quote.work; let i = $index) {
                    <figure
                      class="flex flex-col gap-4 transition-all duration-300 [grid-area:1/1] motion-reduce:transition-none"
                      [class.delay-300]="i === index()"
                      [class.invisible]="i !== index()"
                      [class.opacity-0]="i !== index()"
                    >
                      <p class="book-runhead book-chapter hidden md:block">Capítulo {{ quote.chapter }}</p>
                      <blockquote class="book-quote">{{ quote.text }}</blockquote>
                      <figcaption class="text-right text-base text-slate-500">
                        — <cite>{{ quote.work }}</cite
                        >, {{ quote.author }}
                      </figcaption>
                    </figure>
                  }
                </div>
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
              <p class="book-folio hidden md:block" aria-hidden="true">12</p>
            </aside>

            <div class="book-page book-page--right">
              <p class="book-runhead hidden md:block">Tu biblioteca personal</p>
              <div class="book-body">
                <h1 id="auth-title" class="book-title">{{ heading() }}</h1>
                <div class="book-rule" aria-hidden="true">❦</div>
                <div class="book-form">
                  <ng-content />
                </div>
              </div>
              <p class="book-folio hidden md:block" aria-hidden="true">13</p>
            </div>

            <div class="book-leaf" aria-hidden="true"></div>
          </div>
          <span class="book-ribbon" aria-hidden="true"></span>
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
