import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { RouterLink, RouterLinkActive, Router } from '@angular/router';
import { AuthService } from '../../core/services/auth.service';
import { DarkModeToggleComponent } from './dark-mode-toggle.component';
import { IconComponent } from './icon.component';
import { ClickOutsideDirective } from '../directives/click-outside.directive';

@Component({
  selector: 'app-navbar',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, RouterLinkActive, DarkModeToggleComponent, ClickOutsideDirective, IconComponent],
  template: `
    <header role="banner" class="sticky top-0 z-30 border-b border-slate-200 bg-white/90 backdrop-blur dark:border-slate-800 dark:bg-slate-950/90">
      <div class="mx-auto flex max-w-screen-2xl items-center justify-between gap-4 px-4 py-3">
        <a routerLink="/dashboard" class="flex items-center gap-2 text-lg font-bold" aria-label="MyLibrary, ir al panel">
          <span class="text-primary-600 dark:text-primary-400" aria-hidden="true">
            <app-icon name="book-open" [size]="24" [strokeWidth]="2" />
          </span>
          MyLibrary
        </a>

        <!-- Con cinco entradas y el buscador, la barra solo cabe desde 1024 px; antes va el menú -->
        <nav role="navigation" aria-label="Navegación principal" class="hidden items-center gap-1 lg:flex">
          @for (item of navItems; track item.path) {
            <a
              [routerLink]="item.path"
              routerLinkActive="bg-slate-100 dark:bg-slate-800 text-primary-700 dark:text-primary-300"
              class="rounded-lg px-3 py-2 text-sm font-medium hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              {{ item.label }}
            </a>
          }
        </nav>

        <!-- Búsqueda global -->
        <form
          role="search"
          class="hidden flex-1 lg:flex lg:max-w-xs"
          (submit)="search($event)"
        >
          <div class="relative w-full">
            <span class="pointer-events-none absolute inset-y-0 left-3 flex items-center text-slate-400" aria-hidden="true">
              <app-icon name="search" [size]="16" />
            </span>
            <input
              #searchInput
              type="search"
              name="q"
              class="input w-full py-1.5 pl-9 pr-3 text-sm"
              placeholder="Buscar libro…"
              aria-label="Buscar en mis libros"
            />
          </div>
        </form>

        <div class="flex items-center gap-2">
          <app-dark-mode-toggle />

          <div class="relative" (appClickOutside)="menuOpen.set(false)">
            <button
              type="button"
              class="btn-secondary"
              [attr.aria-expanded]="menuOpen()"
              aria-haspopup="menu"
              aria-controls="user-menu"
              (click)="toggleMenu()"
              (keydown.escape)="menuOpen.set(false)"
              [attr.aria-label]="'Menú de ' + auth.user()?.username"
            >
              <!-- En el teléfono el nombre no entra: va su inicial -->
              <span class="font-semibold uppercase sm:hidden">{{ auth.user()?.username?.charAt(0) }}</span>
              <span class="hidden max-w-32 truncate sm:inline">{{ auth.user()?.username }}</span>
              <svg class="h-4 w-4" fill="currentColor" viewBox="0 0 20 20" aria-hidden="true">
                <path fill-rule="evenodd" d="M5.23 7.21a.75.75 0 011.06.02L10 11.17l3.71-3.94a.75.75 0 111.08 1.04l-4.25 4.5a.75.75 0 01-1.08 0l-4.25-4.5a.75.75 0 01.02-1.06z" clip-rule="evenodd" />
              </svg>
            </button>
            @if (menuOpen()) {
              <div
                id="user-menu"
                role="menu"
                class="card absolute right-0 mt-2 w-48 overflow-hidden py-1 shadow-lg"
              >
                <a
                  role="menuitem"
                  routerLink="/profile"
                  class="block px-4 py-2 text-sm hover:bg-slate-100 dark:hover:bg-slate-800"
                  (click)="menuOpen.set(false)"
                >
                  Mi perfil
                </a>
                <a
                  role="menuitem"
                  routerLink="/export"
                  class="block px-4 py-2 text-sm hover:bg-slate-100 dark:hover:bg-slate-800"
                  (click)="menuOpen.set(false)"
                >
                  Exportar datos
                </a>
                <button
                  role="menuitem"
                  type="button"
                  class="block w-full px-4 py-2 text-left text-sm text-red-600 hover:bg-slate-100 dark:text-red-400 dark:hover:bg-slate-800"
                  (click)="auth.logout()"
                >
                  Cerrar sesión
                </button>
              </div>
            }
          </div>

          <button
            type="button"
            class="btn-secondary !hidden !p-2 sm:!inline-flex lg:!hidden"
            [attr.aria-expanded]="mobileOpen()"
            aria-controls="mobile-nav"
            aria-label="Abrir menú de navegación"
            (click)="toggleMobile()"
          >
            <svg class="h-5 w-5" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24" aria-hidden="true">
              <path stroke-linecap="round" stroke-linejoin="round" d="M3.75 6.75h16.5M3.75 12h16.5m-16.5 5.25h16.5" />
            </svg>
          </button>
        </div>
      </div>

      @if (mobileOpen()) {
        <nav id="mobile-nav" role="navigation" aria-label="Navegación móvil" class="border-t border-slate-200 px-4 py-2 dark:border-slate-800 max-sm:hidden lg:hidden">
          <!-- El buscador de la barra no cabe en pantallas chicas: va acá -->
          <form role="search" class="mb-2" (submit)="search($event); mobileOpen.set(false)">
            <div class="relative w-full">
              <span class="pointer-events-none absolute inset-y-0 left-3 flex items-center text-slate-400" aria-hidden="true">
                <app-icon name="search" [size]="16" />
              </span>
              <input
                type="search"
                name="q"
                class="input w-full py-1.5 pl-9 pr-3 text-sm"
                placeholder="Buscar libro…"
                aria-label="Buscar en mis libros"
              />
            </div>
          </form>
          @for (item of navItems; track item.path) {
            <a
              [routerLink]="item.path"
              routerLinkActive="text-primary-700 dark:text-primary-300"
              class="block rounded-lg px-3 py-2 text-sm font-medium hover:bg-slate-100 dark:hover:bg-slate-800"
              (click)="mobileOpen.set(false)"
            >
              {{ item.label }}
            </a>
          }
        </nav>
      }
    </header>

    <!-- Teléfono: las secciones a mano, abajo. Fuera del header: su desenfoque atraparía lo fijo -->
    <nav
      role="navigation"
      aria-label="Secciones"
      class="fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-white pb-[env(safe-area-inset-bottom)] dark:border-slate-800 dark:bg-slate-950 sm:hidden"
      (appClickOutside)="moreOpen.set(false)"
    >
      @if (moreOpen()) {
        <div id="phone-more" class="border-b border-slate-200 p-3 dark:border-slate-800">
          <form role="search" class="mb-2" (submit)="search($event); moreOpen.set(false)">
            <input type="search" name="q" class="input w-full py-2 text-sm" placeholder="Buscar libro…" aria-label="Buscar en mis libros" />
          </form>
          @for (item of moreItems; track item.path) {
            <a
              [routerLink]="item.path"
              routerLinkActive="text-primary-700 dark:text-primary-300"
              class="block rounded-lg px-3 py-3 text-sm font-medium"
              (click)="moreOpen.set(false)"
            >
              {{ item.label }}
            </a>
          }
        </div>
      }
      <div class="grid grid-cols-4">
        @for (tab of tabs; track tab.path) {
          <a
            [routerLink]="tab.path"
            routerLinkActive="!text-primary-700 dark:!text-primary-300"
            class="phone-tab"
            (click)="moreOpen.set(false)"
          >
            <app-icon [name]="tab.icon" [size]="22" />
            {{ tab.label }}
          </a>
        }
        <button type="button" class="phone-tab" (click)="moreOpen.set(!moreOpen())" [attr.aria-expanded]="moreOpen()" aria-controls="phone-more">
          <app-icon name="list" [size]="22" />
          Más
        </button>
      </div>
    </nav>
  `,
  styles: `
    .phone-tab {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 0.125rem;
      min-height: 3.5rem;
      justify-content: center;
      font-size: 0.75rem;
    }
  `
})
export class NavbarComponent {
  protected readonly auth = inject(AuthService);
  private readonly router = inject(Router);

  protected readonly menuOpen = signal(false);
  protected readonly mobileOpen = signal(false);

  protected readonly navItems = [
    { path: '/dashboard', label: 'Panel' },
    { path: '/books', label: 'Mis libros' },
    { path: '/sagas', label: 'Sagas' },
    { path: '/shelf', label: 'Biblioteca 3D' },
    { path: '/categories', label: 'Categorías' }
  ];

  // Barra inferior del teléfono
  protected readonly moreOpen = signal(false);
  protected readonly tabs = [
    { path: '/dashboard', label: 'Panel', icon: 'home' },
    { path: '/books', label: 'Libros', icon: 'books' },
    { path: '/sagas', label: 'Sagas', icon: 'stack' }
  ];
  protected readonly moreItems = [
    { path: '/shelf', label: 'Biblioteca 3D' },
    { path: '/categories', label: 'Categorías' }
  ];

  toggleMenu(): void {
    this.menuOpen.update((open) => !open);
  }

  toggleMobile(): void {
    this.mobileOpen.update((open) => !open);
  }

  search(event: Event): void {
    event.preventDefault();
    const form = event.target as HTMLFormElement;
    const q = (form.elements.namedItem('q') as HTMLInputElement)?.value.trim();
    if (q) {
      void this.router.navigate(['/books'], { queryParams: { search: q } });
      form.reset();
    }
  }
}
