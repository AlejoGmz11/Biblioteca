import { ComponentFixture, TestBed, fakeAsync, tick } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { AuthBookComponent, QUOTE_INTERVAL_MS } from './auth-book.component';
import { LoginPage } from './login.page';
import { environment } from '../../../environments/environment';

describe('Acceso: libro abierto', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [AuthBookComponent, LoginPage],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])]
    }).compileComponents();
    spyOn(window, 'matchMedia').and.returnValue({ matches: false } as MediaQueryList);
  });

  describe('AuthBookComponent', () => {
    let fixture: ComponentFixture<AuthBookComponent>;

    function visibleQuote(): string {
      const shown = fixture.nativeElement.querySelectorAll('figure:not(.invisible)');
      expect(shown.length).toBe(1);
      return shown[0].querySelector('blockquote').textContent.trim();
    }

    function create(): void {
      fixture = TestBed.createComponent(AuthBookComponent);
      fixture.componentRef.setInput('heading', 'Inicia sesión');
      fixture.autoDetectChanges();
      tick();
    }

    it('changes the quote over time and stops while paused', fakeAsync(() => {
      create();
      const first = visibleQuote();

      tick(QUOTE_INTERVAL_MS);
      fixture.detectChanges();
      const second = visibleQuote();
      expect(second).not.toBe(first);

      fixture.nativeElement.querySelector('[aria-label="Pausar las frases"]').click();
      tick(QUOTE_INTERVAL_MS * 3);
      fixture.detectChanges();
      expect(visibleQuote()).toBe(second);

      fixture.destroy();
    }));
  });

  describe('LoginPage', () => {
    it('shows the server error inside the form and clears it on edit', () => {
      const httpMock = TestBed.inject(HttpTestingController);
      const fixture = TestBed.createComponent(LoginPage);
      fixture.detectChanges();
      const cmp = fixture.componentInstance as any;
      cmp.form.setValue({ username: 'ana', password: 'mal' });
      cmp.submit();

      httpMock
        .expectOne(`${environment.apiUrl}/auth/login`)
        .flush({ message: 'Credenciales inválidas' }, { status: 401, statusText: 'Unauthorized' });
      fixture.detectChanges();
      expect(fixture.nativeElement.querySelector('form').textContent).toContain('Credenciales inválidas');

      cmp.form.patchValue({ password: 'otra' });
      fixture.detectChanges();
      expect(fixture.nativeElement.textContent).not.toContain('Credenciales inválidas');
      httpMock.verify();
    });
  });
});
