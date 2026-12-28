import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { AuthService } from '../../core/services/auth.service';
import { SeoService } from '../../core/services/seo.service';
import { AuthBookComponent } from './auth-book.component';
import { PasswordInputComponent } from './password-input.component';

@Component({
  selector: 'app-login-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, RouterLink, AuthBookComponent, PasswordInputComponent],
  template: `
    <app-auth-book heading="Inicia sesión">
      <p class="text-sm text-slate-500 dark:text-slate-400">Accede a tu biblioteca personal</p>

      <form [formGroup]="form" (ngSubmit)="submit()" class="mt-6 space-y-4" novalidate>
        <div>
          <label class="label" for="username">Nombre de usuario</label>
          <input
            id="username"
            type="text"
            class="input"
            formControlName="username"
            autocomplete="username"
            [attr.aria-invalid]="isInvalid('username')"
            [attr.aria-errormessage]="isInvalid('username') ? 'username-error' : null"
          />
          @if (isInvalid('username')) {
            <p id="username-error" class="error-text" role="alert">El nombre de usuario es obligatorio</p>
          }
        </div>

        <div>
          <label class="label" for="password">Contraseña</label>
          <app-password-input
            inputId="password"
            autocomplete="current-password"
            errorId="password-error"
            [control]="form.controls.password"
            [invalid]="isInvalid('password')"
          />
          @if (isInvalid('password')) {
            <p id="password-error" class="error-text" role="alert">La contraseña es obligatoria</p>
          }
          <p class="mt-1 text-right text-sm">
            <a routerLink="/forgot-password" class="text-primary-600 hover:underline dark:text-primary-300">
              ¿Olvidaste tu contraseña?
            </a>
          </p>
        </div>

        @if (error()) {
          <p class="error-text" role="alert">{{ error() }}</p>
        }

        <button type="submit" class="btn-primary w-full" [disabled]="loading()">
          {{ loading() ? 'Entrando…' : 'Entrar' }}
        </button>
      </form>

      <p class="mt-6 text-center text-sm text-slate-500 dark:text-slate-400">
        ¿No tienes cuenta?
        <a routerLink="/register" class="font-medium text-primary-600 hover:underline dark:text-primary-300">
          Regístrate
        </a>
      </p>
    </app-auth-book>
  `
})
export class LoginPage {
  private readonly fb = inject(FormBuilder);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);

  protected readonly loading = signal(false);
  protected readonly error = signal<string | null>(null);

  protected readonly form = this.fb.nonNullable.group({
    username: ['', Validators.required],
    password: ['', Validators.required]
  });

  constructor() {
    inject(SeoService).apply({
      title: 'Iniciar sesión — MyLibrary',
      description: 'Accede a tu biblioteca personal en MyLibrary.',
      path: '/login'
    });
    this.form.valueChanges.pipe(takeUntilDestroyed()).subscribe(() => this.error.set(null));
  }

  isInvalid(control: 'username' | 'password'): boolean {
    const c = this.form.controls[control];
    return c.invalid && c.touched;
  }

  submit(): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    this.loading.set(true);
    this.error.set(null);
    this.auth.login(this.form.getRawValue()).subscribe({
      next: () => {
        this.loading.set(false);
        void this.router.navigate(['/dashboard']);
      },
      error: (err) => {
        this.loading.set(false);
        this.error.set(err?.error?.message ?? 'No se pudo iniciar sesión');
      }
    });
  }
}
