import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { IconComponent } from '../../shared/components/icon.component';

/** Las pestañas del panel lateral del lector. */
export type PanelTab = 'toc' | 'search' | 'dictionary';

const LABELS: Record<PanelTab, string> = { toc: 'Índice', search: 'Buscar', dictionary: 'Diccionario' };

/**
 * Panel lateral del lector con pestañas (índice, búsqueda y diccionario). Solo pone el marco: el
 * contenido de cada pestaña lo da quien lo usa, que lo deja siempre montado y oculta las que no
 * están a la vista, para que la búsqueda y el diccionario no pierdan lo que llevan al cambiar.
 */
@Component({
  selector: 'app-reader-panel',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [IconComponent],
  host: { class: 'flex h-full min-h-0 flex-col border-l border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900' },
  template: `
    <div class="flex items-center gap-1 border-b border-slate-200 px-2 py-1.5 dark:border-slate-800">
      <div class="flex min-w-0 flex-1 gap-0.5" role="tablist" aria-label="Panel del libro" (keydown)="onKeydown($event)">
        @for (tab of tabs(); track tab) {
          <button
            type="button"
            role="tab"
            [id]="'reader-tab-' + tab"
            [attr.aria-selected]="tab === active()"
            [attr.aria-controls]="'reader-tabpanel-' + tab"
            [attr.tabindex]="tab === active() ? 0 : -1"
            [class]="tabClass(tab)"
            (click)="selected.emit(tab)"
          >
            {{ label(tab) }}
          </button>
        }
      </div>
      <button type="button" class="icon-btn !h-8 !w-8 shrink-0" (click)="closed.emit()" aria-label="Cerrar panel">
        <app-icon name="x-mark" [size]="14" />
      </button>
    </div>
    <div class="min-h-0 flex-1">
      <ng-content />
    </div>
  `
})
export class ReaderPanelComponent {
  readonly tabs = input.required<PanelTab[]>();
  readonly active = input.required<PanelTab>();
  readonly selected = output<PanelTab>();
  readonly closed = output<void>();

  protected label(tab: PanelTab): string {
    return LABELS[tab];
  }

  protected tabClass(tab: PanelTab): string {
    const base = 'rounded-lg px-2.5 py-1.5 text-sm font-medium transition-colors ';
    return tab === this.active()
      ? base + 'bg-primary-100 text-primary-800 dark:bg-primary-900/40 dark:text-primary-200'
      : base + 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800';
  }

  /** Flechas entre pestañas, como en cualquier lista de pestañas. */
  protected onKeydown(event: KeyboardEvent): void {
    const tabs = this.tabs();
    const current = tabs.indexOf(this.active());
    let next = current;
    if (event.key === 'ArrowRight') next = (current + 1) % tabs.length;
    else if (event.key === 'ArrowLeft') next = (current - 1 + tabs.length) % tabs.length;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = tabs.length - 1;
    else return;
    event.preventDefault();
    this.selected.emit(tabs[next]);
    // La pestaña nueva recibe el foco una vez que Angular la marcó como activa
    const list = event.currentTarget as HTMLElement;
    queueMicrotask(() => list.querySelector<HTMLElement>(`#reader-tab-${tabs[next]}`)?.focus());
  }
}
