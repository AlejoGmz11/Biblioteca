import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { SagaCover } from '../../core/models';
import { BookService } from '../../core/services/book.service';

const GRADIENTS = [
  'linear-gradient(145deg,#8c6e3f,#5c3a1a)',
  'linear-gradient(145deg,#4a7c59,#2d5a3a)',
  'linear-gradient(145deg,#5c6b3a,#3d4a26)',
  'linear-gradient(145deg,#a0522d,#7a3a1f)',
  'linear-gradient(145deg,#b08040,#8c5820)'
];

/** Las portadas de una saga apiladas, una un poco detrás de otra. */
@Component({
  selector: 'app-saga-covers',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block shrink-0', 'aria-hidden': 'true' },
  template: `
    <div class="relative" [style.width.px]="stackWidth()" [style.height.px]="height()">
      @for (cover of covers(); track cover.bookId; let i = $index) {
        <div
          class="absolute top-0 overflow-hidden rounded-md shadow-md ring-1 ring-black/10"
          [style.left.px]="i * offset()"
          [style.width.px]="size()"
          [style.height.px]="height()"
          [style.z-index]="covers().length - i"
        >
          @if (url(cover); as src) {
            <img [src]="src" alt="" loading="lazy" class="h-full w-full object-cover" />
          } @else {
            <div class="h-full w-full" [style.background]="gradient(cover)"></div>
          }
        </div>
      }
    </div>
  `
})
export class SagaCoversComponent {
  private readonly books = inject(BookService);

  readonly covers = input.required<SagaCover[]>();
  /** Ancho de cada portada en píxeles. */
  readonly size = input(56);

  protected readonly height = computed(() => Math.round(this.size() * 1.5));
  protected readonly offset = computed(() => Math.round(this.size() * 0.32));
  protected readonly stackWidth = computed(
    () => this.size() + Math.max(0, this.covers().length - 1) * this.offset()
  );

  protected url(cover: SagaCover): string | null {
    return this.books.coverUrl({ imageUrl: cover.imageUrl ?? null, imagePath: cover.imagePath ?? null });
  }

  protected gradient(cover: SagaCover): string {
    return GRADIENTS[cover.bookId % GRADIENTS.length];
  }
}
