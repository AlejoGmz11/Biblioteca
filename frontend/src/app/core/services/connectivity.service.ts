import { DestroyRef, Injectable, NgZone, PLATFORM_ID, inject, signal } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';

/** Si el navegador dice que hay conexión. En el servidor (SSR) se da por buena. */
@Injectable({ providedIn: 'root' })
export class ConnectivityService {
  private readonly zone = inject(NgZone);
  private readonly state = signal(true);

  /** Falso cuando el navegador avisa de que se perdió la red. */
  readonly online = this.state.asReadonly();

  constructor() {
    if (!isPlatformBrowser(inject(PLATFORM_ID))) {
      return;
    }
    this.state.set(navigator.onLine);
    const update = () => this.zone.run(() => this.state.set(navigator.onLine));
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    inject(DestroyRef).onDestroy(() => {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
    });
  }
}
