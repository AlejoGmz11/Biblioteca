import { ChangeDetectionStrategy, Component, input, signal } from '@angular/core';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { IconComponent } from '../../shared/components/icon.component';

/** Campo de contraseña con botón para mostrarla u ocultarla. */
@Component({
  selector: 'app-password-input',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, IconComponent],
  host: { class: 'relative block' },
  template: `
    <input
      class="input pr-11"
      [id]="inputId()"
      [type]="visible() ? 'text' : 'password'"
      [formControl]="control()"
      [attr.autocomplete]="autocomplete()"
      [attr.aria-describedby]="describedBy()"
      [attr.aria-invalid]="invalid()"
      [attr.aria-errormessage]="invalid() ? errorId() : null"
    />
    <button
      type="button"
      class="icon-btn absolute inset-y-0 right-0 my-auto"
      (click)="visible.set(!visible())"
      [attr.aria-label]="visible() ? 'Ocultar contraseña' : 'Mostrar contraseña'"
      [attr.aria-controls]="inputId()"
    >
      <app-icon [name]="visible() ? 'eye-slash' : 'eye'" [size]="18" />
    </button>
  `
})
export class PasswordInputComponent {
  readonly control = input.required<FormControl<string>>();
  readonly inputId = input.required<string>();
  readonly autocomplete = input.required<'current-password' | 'new-password'>();
  readonly invalid = input(false);
  readonly errorId = input<string>();
  readonly describedBy = input<string>();

  protected readonly visible = signal(false);
}
