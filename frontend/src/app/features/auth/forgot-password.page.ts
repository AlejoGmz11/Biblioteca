import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { AuthService } from '../../core/services/auth.service';
import { SeoService } from '../../core/services/seo.service';
import { AuthBookComponent } from './auth-book.component';

@Component({
  selector: 'app-forgot-password-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, RouterLink, AuthBookComponent],
  template: `
    <app-auth-book heading="¿Olvidaste tu contraseña?">
      @if (sent()) {
        <div role="status" aria-live="polite">
          <h2 class="text-lg font-semibold">Revisa tu correo</h2>
          <p class="mt-2 text-sm text-slate-600 dark:text-slate-300">
            Si <strong>{{ form.controls.email.value }}</strong> está registrado, te hemos enviado un
            enlace para elegir una contraseña nueva. Caduca en 30 minutos.
          </p>
          <p class="mt-2 text-xs text-slate-500 dark:text-slate-400">
            ¿No llega? Mira en la carpeta de spam o vuelve a solicitarlo.
          </p>
          <div class="mt-6 flex flex-wrap gap-3">
            <button type="button" class="btn-secondary" (click)="sent.set(false)">Reenviar</button>
            <a routerLink="/login" class="btn-primary">Volver al inicio de sesión</a>
          </div>
        </div>
      } @else {
        <p class="text-sm text-slate-500 dark:text-slate-400">
          Escribe el email de tu cuenta y te enviaremos un enlace para restablecerla.
        </p>
        <form [formGroup]="form" (ngSubmit)="submit()" class="mt-6 space-y-4" novalidate>
          <div>
            <label class="label" for="forgot-email">Email</label>
            <input
              id="forgot-email"
              type="email"
              class="input"
              formControlName="email"
              autocomplete="email"
              [attr.aria-invalid]="isInvalid()"
              [attr.aria-errormessage]="isInvalid() ? 'forgot-email-error' : null"
            />
            @if (isInvalid()) {
              <p id="forgot-email-error" class="error-text" role="alert">Introduce un email válido</p>
            }
          </div>

          @if (error()) {
            <p class="error-text" role="alert">{{ error() }}</p>
          }

          <button type="submit" class="btn-primary w-full" [disabled]="loading()">
            {{ loading() ? 'Enviando…' : 'Enviarme el enlace' }}
          </button>
        </form>
        <p class="mt-6 text-center text-sm">
          <a routerLink="/login" class="font-medium text-primary-600 hover:underline dark:text-primary-300">
            Volver al inicio de sesión
          </a>
        </p>
      }
    </app-auth-book>
  `
})
export class ForgotPasswordPage {
  private readonly fb = inject(FormBuilder);
  private readonly auth = inject(AuthService);

  protected readonly loading = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly sent = signal(false);

  protected readonly form = this.fb.nonNullable.group({
    email: ['', [Validators.required, Validators.email]]
  });

  constructor() {
    inject(SeoService).apply({
      title: 'Recuperar contraseña — MyLibrary',
      description: 'Solicita un enlace para restablecer la contraseña de tu cuenta de MyLibrary.',
      path: '/forgot-password'
    });
    this.form.valueChanges.pipe(takeUntilDestroyed()).subscribe(() => this.error.set(null));
  }

  isInvalid(): boolean {
    const c = this.form.controls.email;
    return c.invalid && c.touched;
  }

  submit(): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    this.loading.set(true);
    this.error.set(null);
    this.auth.forgotPassword(this.form.getRawValue().email).subscribe({
      next: () => {
        this.loading.set(false);
        this.sent.set(true);
      },
      error: (err) => {
        this.loading.set(false);
        this.error.set(err?.error?.message ?? 'No se pudo enviar el correo. Inténtalo de nuevo');
      }
    });
  }
}
