import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  AbstractControl,
  FormBuilder,
  ReactiveFormsModule,
  ValidationErrors,
  Validators
} from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { AuthService } from '../../core/services/auth.service';
import { SeoService } from '../../core/services/seo.service';
import { ToastService } from '../../core/services/toast.service';
import { AuthBookComponent } from './auth-book.component';
import { PasswordInputComponent } from './password-input.component';

function passwordsMatch(group: AbstractControl): ValidationErrors | null {
  const password = group.get('password')?.value;
  const confirm = group.get('confirm')?.value;
  return !confirm || password === confirm ? null : { mismatch: true };
}

/** Página a la que llega el enlace del email: /reset-password?token=… */
@Component({
  selector: 'app-reset-password-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, RouterLink, AuthBookComponent, PasswordInputComponent],
  template: `
    <app-auth-book heading="Nueva contraseña">
      @if (!hasToken()) {
        <div role="alert">
          <p class="font-medium">Este enlace no es válido</p>
          <p class="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Falta el código de recuperación. Abre el enlace del correo o solicita uno nuevo.
          </p>
          <a routerLink="/forgot-password" class="btn-primary mt-6">Solicitar otro enlace</a>
        </div>
      } @else {
        <p class="text-sm text-slate-500 dark:text-slate-400">Elige tu nueva contraseña.</p>
        <form [formGroup]="form" (ngSubmit)="submit()" class="mt-6 space-y-4" novalidate>
          <div>
            <label class="label" for="reset-password">Nueva contraseña</label>
            <app-password-input
              inputId="reset-password"
              autocomplete="new-password"
              errorId="reset-password-error"
              describedBy="reset-password-hint"
              [control]="form.controls.password"
              [invalid]="isInvalid('password')"
            />
            <p id="reset-password-hint" class="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Mínimo 8 caracteres
            </p>
            @if (isInvalid('password')) {
              <p id="reset-password-error" class="error-text" role="alert">
                La contraseña debe tener al menos 8 caracteres
              </p>
            }
          </div>
          <div>
            <label class="label" for="reset-confirm">Repite la contraseña</label>
            <app-password-input
              inputId="reset-confirm"
              autocomplete="new-password"
              errorId="reset-confirm-error"
              [control]="form.controls.confirm"
              [invalid]="showMismatch()"
            />
            @if (showMismatch()) {
              <p id="reset-confirm-error" class="error-text" role="alert">Las contraseñas no coinciden</p>
            }
          </div>

          @if (error()) {
            <p class="error-text" role="alert">{{ error() }}</p>
          }

          <button type="submit" class="btn-primary w-full" [disabled]="loading()">
            {{ loading() ? 'Guardando…' : 'Guardar contraseña' }}
          </button>
        </form>
      }
    </app-auth-book>
  `
})
export class ResetPasswordPage {
  private readonly fb = inject(FormBuilder);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly toast = inject(ToastService);

  /** Query param `token`, enlazado por withComponentInputBinding. */
  readonly token = input<string>();

  protected readonly hasToken = computed(() => !!this.token()?.trim());
  protected readonly loading = signal(false);
  protected readonly error = signal<string | null>(null);

  protected readonly form = this.fb.nonNullable.group(
    {
      password: ['', [Validators.required, Validators.minLength(8)]],
      confirm: ['', Validators.required]
    },
    { validators: passwordsMatch }
  );

  constructor() {
    inject(SeoService).apply({ title: 'Nueva contraseña — MyLibrary', path: '/reset-password' });
    this.form.valueChanges.pipe(takeUntilDestroyed()).subscribe(() => this.error.set(null));
  }

  isInvalid(control: 'password'): boolean {
    const c = this.form.controls[control];
    return c.invalid && c.touched;
  }

  showMismatch(): boolean {
    return this.form.hasError('mismatch') && this.form.controls.confirm.touched;
  }

  submit(): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    this.loading.set(true);
    this.error.set(null);
    this.auth.resetPassword(this.token()!, this.form.getRawValue().password).subscribe({
      next: () => {
        this.loading.set(false);
        this.toast.success('Contraseña restablecida. Ya puedes iniciar sesión');
        void this.router.navigate(['/login']);
      },
      error: (err) => {
        this.loading.set(false);
        this.error.set(err?.error?.message ?? 'No se pudo restablecer la contraseña');
      }
    });
  }
}
