import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { NavbarComponent } from './navbar.component';

describe('NavbarComponent', () => {
  let fixture: ComponentFixture<NavbarComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [NavbarComponent],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])]
    }).compileComponents();
    fixture = TestBed.createComponent(NavbarComponent);
    fixture.detectChanges();
  });

  it('links to every section, sagas included', () => {
    const links = Array.from(fixture.nativeElement.querySelectorAll('nav[aria-label="Navegación principal"] a')) as HTMLAnchorElement[];

    expect(links.map((a) => a.textContent?.trim())).toEqual([
      'Panel', 'Mis libros', 'Sagas', 'Biblioteca 3D', 'Categorías'
    ]);
    expect(links[2].getAttribute('href')).toBe('/sagas');
  });

  it('keeps the search and every section in the menu of narrow screens', () => {
    expect(fixture.nativeElement.querySelector('#mobile-nav')).toBeNull();

    (fixture.nativeElement.querySelector('button[aria-label="Abrir menú de navegación"]') as HTMLButtonElement).click();
    fixture.detectChanges();

    const menu = fixture.nativeElement.querySelector('#mobile-nav') as HTMLElement;
    expect(Array.from(menu.querySelectorAll('a')).map((a) => a.textContent?.trim())).toEqual([
      'Panel', 'Mis libros', 'Sagas', 'Biblioteca 3D', 'Categorías'
    ]);
    expect(menu.querySelector('input[type="search"]')).not.toBeNull();
  });
});
