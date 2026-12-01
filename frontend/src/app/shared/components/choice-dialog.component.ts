import { ChangeDetectionStrategy, Component, ElementRef, effect, input, output, viewChildren } from '@angular/core';

export interface Choice {
  id: string;
  label: string;
  /** La opción recomendada: se destaca y recibe el foco. */
  primary?: boolean;
}

let nextId = 0;

/** Diálogo para elegir entre varias formas de hacer algo, o cancelar. */
@Component({
  selector: 'app-choice-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '(document:keydown.escape)': 'onEscape()'
  },
  template: `
    @if (open()) {
      <div class="fixed inset-0 z-40 flex items-center justify-center bg-black/50 p-4" (click)="cancelled.emit()">
        <div
          role="alertdialog"
          aria-modal="true"
          [attr.aria-labelledby]="titleId"
          [attr.aria-describedby]="messageId"
          class="card w-full max-w-md p-6"
          (click)="$event.stopPropagation()"
        >
          <h2 [id]="titleId" class="text-lg font-semibold">{{ title() }}</h2>
          <p [id]="messageId" class="mt-2 text-sm text-slate-600 dark:text-slate-400">{{ message() }}</p>
          <div class="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:flex-wrap sm:justify-end">
            <button type="button" class="btn-secondary" (click)="cancelled.emit()">Cancelar</button>
            @for (choice of choices(); track choice.id) {
              <button
                #choiceButton
                type="button"
                [class]="choice.primary ? 'btn-primary' : 'btn-secondary'"
                [attr.data-primary]="choice.primary ? '' : null"
                (click)="chosen.emit(choice.id)"
              >
                {{ choice.label }}
              </button>
            }
          </div>
        </div>
      </div>
    }
  `
})
export class ChoiceDialogComponent {
  readonly open = input.required<boolean>();
  readonly title = input.required<string>();
  readonly message = input('');
  readonly choices = input.required<Choice[]>();

  readonly chosen = output<string>();
  readonly cancelled = output<void>();

  protected readonly titleId = `choice-title-${++nextId}`;
  protected readonly messageId = `choice-message-${nextId}`;

  private readonly buttons = viewChildren<ElementRef<HTMLButtonElement>>('choiceButton');

  constructor() {
    // El foco entra al diálogo al abrirse
    effect(() => {
      const buttons = this.buttons();
      if (!this.open() || buttons.length === 0) return;
      const preferred = buttons.find((button) => button.nativeElement.hasAttribute('data-primary'));
      setTimeout(() => (preferred ?? buttons[0]).nativeElement.focus());
    });
  }

  onEscape(): void {
    if (this.open()) this.cancelled.emit();
  }
}
