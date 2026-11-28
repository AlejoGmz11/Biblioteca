import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  NgZone,
  afterNextRender,
  inject,
  signal,
  viewChild
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { Subscription } from 'rxjs';
import { ShelfBook } from '../../core/models';
import { BookService } from '../../core/services/book.service';
import { SeoService } from '../../core/services/seo.service';
import { ShelfBookPanelComponent } from './book-panel.component';
import type { LibraryScene } from './scene/library-scene';

/** Radianes de riel por píxel arrastrado o desplazado. */
const DRAG_SPEED = 0.0032;
const WHEEL_SPEED = 0.0011;
const KEY_STEP = 0.18;
/** Píxeles que puede moverse el puntero sin que un toque pase a ser arrastre. */
const TAP_SLOP = 6;
/** Píxeles de giro por cada pulsación de flecha con un libro abierto. */
const KEY_TURN = 40;
/** Desde este ancho el panel va al costado; por debajo, abajo. */
const WIDE = 768;
/** Distancia mínima del centro de la etiqueta a los costados de la pantalla. */
const TIP_MARGIN = 120;

interface Gesture {
  startX: number;
  startY: number;
  x: number;
  y: number;
  dragging: boolean;
}

interface Tooltip {
  title: string;
  author: string;
  x: number;
  y: number;
}

@Component({
  selector: 'app-shelf-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, ShelfBookPanelComponent],
  template: `
    <section class="fixed inset-0 z-40 bg-black text-amber-50" aria-labelledby="shelf-title" (keydown.escape)="close()">
      <h1 id="shelf-title" class="sr-only">Mi biblioteca en 3D</h1>

      <canvas
        #canvas
        class="h-full w-full touch-none outline-none active:cursor-grabbing"
        [class.cursor-grab]="!tooltip()"
        [class.cursor-pointer]="tooltip()"
        tabindex="0"
        role="application"
        aria-label="Sala de la biblioteca. Usá las flechas para recorrerla o para girar el libro abierto."
        (pointerdown)="pointerDown($event)"
        (pointermove)="pointerMove($event)"
        (pointerup)="pointerUp($event)"
        (pointercancel)="pointerCancel()"
        (pointerleave)="clearHover()"
        (keydown.arrowleft)="arrow(-1, 0, $event)"
        (keydown.arrowright)="arrow(1, 0, $event)"
        (keydown.arrowup)="arrow(0, -1, $event)"
        (keydown.arrowdown)="arrow(0, 1, $event)"
      ></canvas>

      <a
        routerLink="/dashboard"
        class="absolute left-4 top-4 rounded-lg bg-black/55 px-3 py-2 text-sm font-medium backdrop-blur hover:bg-black/75"
      >
        ← Volver
      </a>

      @if (status() === 'ready') {
        @if (tooltip(); as tip) {
          <div
            class="pointer-events-none absolute max-w-xs -translate-x-1/2 -translate-y-full rounded-lg bg-black/80 px-3 py-2 text-center text-sm"
            [style.left.px]="tip.x"
            [style.top.px]="tip.y - 14"
          >
            <p class="font-serif text-amber-100">{{ tip.title }}</p>
            <p class="text-xs text-amber-50/70">{{ tip.author }}</p>
          </div>
        }

        @if (selected(); as book) {
          <app-shelf-book-panel [book]="book" (closed)="close()" />
        } @else {
          <p class="pointer-events-none absolute inset-x-0 bottom-4 px-4 text-center text-sm text-amber-100/80">
            Arrastrá, usá la rueda o las flechas para recorrer la sala. Tocá un libro para verlo.
          </p>
        }

        @if (books() === 'error') {
          <div class="absolute right-4 top-4 flex items-center gap-3 rounded-lg bg-black/70 px-4 py-2 text-sm" role="alert">
            No pudimos cargar tus libros.
            <button type="button" class="font-semibold underline" (click)="loadBooks()">Reintentar</button>
          </div>
        } @else if (books() === 'empty') {
          <p class="absolute right-4 top-4 max-w-xs rounded-lg bg-black/70 px-4 py-2 text-sm" role="status">
            Todavía no terminaste ningún libro. Cuando termines uno, aparece en estos estantes.
          </p>
        } @else if (books() === 'loading') {
          <p class="absolute right-4 top-4 rounded-lg bg-black/70 px-4 py-2 text-sm" role="status">
            Acomodando tus libros…
          </p>
        } @else if (unplaced() > 0) {
          <p class="absolute right-4 top-4 rounded-lg bg-black/70 px-4 py-2 text-sm" role="status">
            {{ unplaced() }} libros no entraron en la sala.
          </p>
        }
      } @else if (status() === 'loading') {
        <div class="absolute inset-0 grid place-content-center gap-3 text-center" role="status">
          <p class="text-sm">Abriendo la biblioteca…</p>
          <progress class="w-48" max="1" [value]="progress()"></progress>
        </div>
      } @else {
        <div class="absolute inset-0 grid place-content-center gap-3 px-6 text-center" role="alert">
          <p class="font-medium">No se pudo abrir la biblioteca en 3D.</p>
          <p class="text-sm text-amber-100/80">
            Puede que este navegador no tenga WebGL activado o que falte conexión.
          </p>
          <a routerLink="/books" class="btn-primary mx-auto">Ver mis libros</a>
        </div>
      }
    </section>
  `
})
export class ShelfPage {
  private readonly canvas = viewChild.required<ElementRef<HTMLCanvasElement>>('canvas');
  private readonly zone = inject(NgZone);
  private readonly destroyRef = inject(DestroyRef);
  private readonly bookService = inject(BookService);

  protected readonly status = signal<'loading' | 'ready' | 'error'>('loading');
  protected readonly books = signal<'loading' | 'shown' | 'empty' | 'error'>('loading');
  protected readonly progress = signal(0);
  protected readonly unplaced = signal(0);
  protected readonly selected = signal<ShelfBook | null>(null);
  protected readonly tooltip = signal<Tooltip | null>(null);

  private scene?: LibraryScene;
  private gesture: Gesture | null = null;
  private readonly library = new Map<number, ShelfBook>();
  /** Descargas de la portada y la sinopsis del libro abierto. */
  private details = new Subscription();

  constructor() {
    inject(SeoService).apply({
      title: 'Mi biblioteca en 3D — MyLibrary',
      description: 'Recorre los estantes con los libros que ya leíste.',
      path: '/shelf'
    });
    // WebGL solo existe en el navegador: nada de esto corre durante el SSR.
    afterNextRender(() => void this.start());
  }

  protected pointerDown(event: PointerEvent): void {
    if (event.button !== 0) {
      return;
    }
    const { clientX: x, clientY: y } = event;
    this.gesture = { startX: x, startY: y, x, y, dragging: false };
    this.canvas().nativeElement.setPointerCapture(event.pointerId);
  }

  protected pointerMove(event: PointerEvent): void {
    const gesture = this.gesture;
    if (!gesture) {
      if (event.pointerType === 'mouse') {
        this.look(event);
      }
      return;
    }
    if (!gesture.dragging) {
      if (Math.hypot(event.clientX - gesture.startX, event.clientY - gesture.startY) < TAP_SLOP) {
        return;
      }
      gesture.dragging = true;
      this.clearHover();
      this.scene?.hold(true);
    }
    const dx = event.clientX - gesture.x;
    const dy = event.clientY - gesture.y;
    if (this.selected()) {
      this.scene?.rotate(dx, dy);
    } else {
      this.scene?.move(-dx * DRAG_SPEED);
    }
    gesture.x = event.clientX;
    gesture.y = event.clientY;
  }

  protected pointerUp(event: PointerEvent): void {
    const gesture = this.gesture;
    this.gesture = null;
    this.scene?.hold(false);
    if (!gesture || gesture.dragging) {
      return;
    }
    // Un toque sin arrastre: abre el libro, o lo cierra si fue fuera de él.
    if (this.selected()) {
      if (!this.scene?.hitsOpenBook(event.offsetX, event.offsetY)) {
        this.close();
      }
      return;
    }
    const id = this.scene?.pick(event.offsetX, event.offsetY);
    if (id != null) {
      this.open(id);
    }
  }

  protected pointerCancel(): void {
    this.gesture = null;
    this.scene?.hold(false);
  }

  protected clearHover(): void {
    this.scene?.hover(null);
    this.tooltip.set(null);
  }

  protected arrow(horizontal: number, vertical: number, event: Event): void {
    event.preventDefault();
    if (this.selected()) {
      this.scene?.rotate(horizontal * KEY_TURN, vertical * KEY_TURN, false);
    } else if (horizontal) {
      this.scene?.move(horizontal * KEY_STEP);
    }
  }

  protected close(): void {
    if (!this.selected()) {
      return;
    }
    this.details.unsubscribe();
    this.scene?.close();
    this.selected.set(null);
    this.canvas().nativeElement.focus({ preventScroll: true });
  }

  /** Pide los libros terminados y los pone en los estantes de la sala ya cargada. */
  protected loadBooks(): void {
    this.books.set('loading');
    this.bookService
      .shelf()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (books) => {
          try {
            this.library.clear();
            books.forEach((book) => this.library.set(book.id, book));
            this.unplaced.set(this.zone.runOutsideAngular(() => this.scene?.setLibrary(books) ?? 0));
            this.books.set(books.length ? 'shown' : 'empty');
          } catch (error) {
            console.error('No se pudieron acomodar los libros', error);
            this.books.set('error');
          }
        },
        error: () => this.books.set('error')
      });
  }

  private look(event: PointerEvent): void {
    const element = this.canvas().nativeElement;
    this.scene?.point(
      (event.offsetX / element.clientWidth) * 2 - 1,
      (event.offsetY / element.clientHeight) * 2 - 1
    );
    const id = this.selected() ? null : this.scene?.hover({ x: event.offsetX, y: event.offsetY });
    const book = id != null ? this.library.get(id) : undefined;
    // Cerca de los bordes la etiqueta se corre para no salirse de la pantalla.
    const x = Math.min(Math.max(event.offsetX, TIP_MARGIN), element.clientWidth - TIP_MARGIN);
    this.tooltip.set(book ? { title: book.title, author: book.author, x, y: event.offsetY } : null);
  }

  private open(id: number): void {
    const book = this.library.get(id);
    const element = this.canvas().nativeElement;
    const insets =
      element.clientWidth >= WIDE ? { left: 350, bottom: 0 } : { left: 0, bottom: element.clientHeight * 0.42 };
    if (!book || !this.scene?.open(id, insets)) {
      return;
    }
    this.tooltip.set(null);
    this.selected.set(book);
    this.loadDetails(book);
  }

  /** La portada real y la sinopsis llegan después; mientras tanto se ven las dibujadas. */
  private loadDetails(book: ShelfBook): void {
    this.details.unsubscribe();
    this.details = new Subscription();
    if (book.imagePath || book.imageUrl) {
      this.details.add(
        this.bookService.cover(book.id).subscribe({
          next: (blob) =>
            void createImageBitmap(blob)
              .then((image) => {
                this.scene?.setCover(book.id, image);
                image.close();
              })
              // Una imagen dañada deja la portada dibujada.
              .catch(() => undefined),
          error: () => undefined
        })
      );
    }
    this.details.add(
      this.bookService.get(book.id).subscribe({
        next: (full) => this.scene?.setDescription(book.id, full.description),
        error: () => undefined
      })
    );
  }

  private async start(): Promise<void> {
    let destroyed = false;
    const element = this.canvas().nativeElement;
    // La rueda necesita un listener no pasivo para frenar el scroll de la página.
    const wheel = (event: WheelEvent) => {
      event.preventDefault();
      if (this.selected()) {
        this.scene?.zoom(Math.exp(-event.deltaY * 0.001));
        return;
      }
      const delta = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
      this.tooltip.set(null);
      this.scene?.hover(null);
      this.scene?.move(delta * WHEEL_SPEED);
    };
    const resize = new ResizeObserver(() => this.scene?.resize());
    const overflow = document.documentElement.style.overflow;
    document.documentElement.style.overflow = 'hidden';
    this.destroyRef.onDestroy(() => {
      destroyed = true;
      this.details.unsubscribe();
      element.removeEventListener('wheel', wheel);
      resize.disconnect();
      document.documentElement.style.overflow = overflow;
      this.scene?.dispose();
    });

    try {
      // three.js queda en un chunk aparte que solo se descarga al entrar acá.
      const { LibraryScene } = await import('./scene/library-scene');
      if (destroyed) {
        return;
      }
      await this.zone.runOutsideAngular(async () => {
        this.scene = new LibraryScene({
          canvas: element,
          assets: '/shelf-assets/',
          reducedMotion: window.matchMedia('(prefers-reduced-motion: reduce)').matches,
          onProgress: (fraction) => this.zone.run(() => this.progress.set(fraction))
        });
        element.addEventListener('wheel', wheel, { passive: false });
        resize.observe(element);
        await this.scene.load();
      });
      if (destroyed) {
        return;
      }
      this.status.set('ready');
      this.loadBooks();
    } catch (error) {
      console.error('No se pudo iniciar la biblioteca 3D', error);
      this.status.set('error');
    }
  }
}
