import { Injectable, signal } from '@angular/core';

/** Por debajo del `sm` de Tailwind: ahí el diseño es otro, no el de escritorio achicado. */
export const PHONE_QUERY = '(max-width: 639.98px)';

@Injectable({ providedIn: 'root' })
export class ViewportService {
  private readonly query = typeof window !== 'undefined' ? window.matchMedia(PHONE_QUERY) : null;

  /** La ventana es de teléfono. Sigue los cambios de tamaño y de orientación. */
  readonly phone = signal(this.query?.matches ?? false);

  constructor() {
    this.query?.addEventListener('change', (event) => this.phone.set(event.matches));
  }
}
