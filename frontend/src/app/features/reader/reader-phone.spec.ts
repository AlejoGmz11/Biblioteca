import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { ReaderPage } from './reader.page';
import { tapZone } from './tap-zone';
import { ViewportService } from '../../core/services/viewport.service';

describe('tapZone', () => {
  it('splits the page in previous, controls and next', () => {
    expect([10, 200, 390].map((x) => tapZone(x, 400))).toEqual(['prev', 'center', 'next']);
  });
});

/** En el teléfono se lee sin barras: los toques pasan de página o muestran los controles. */
describe('ReaderPage — teléfono', () => {
  let cmp: any;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [ReaderPage],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])]
    });
    TestBed.inject(ViewportService).phone.set(true);
    const fixture = TestBed.createComponent(ReaderPage);
    fixture.componentRef.setInput('id', '1');
    cmp = fixture.componentInstance;
    cmp.data.set(new ArrayBuffer(0));
    spyOn(cmp, 'turnPage');
  });

  afterEach(() => {
    TestBed.inject(HttpTestingController).match(() => true).forEach((r) => r.flush(null, { status: 500, statusText: 'x' }));
  });

  it('turns pages from the sides while the controls are hidden', () => {
    expect(cmp.chromeVisible()).toBeFalse();
    cmp.onZoneTap('next');
    cmp.onZoneTap('prev');
    expect(cmp.turnPage.calls.allArgs()).toEqual([[1], [-1]]);
  });

  it('shows the controls from the center and any other tap only hides them', () => {
    cmp.onZoneTap('center');
    expect(cmp.chromeVisible()).toBeTrue();
    cmp.onZoneTap('next');
    expect(cmp.chromeVisible()).toBeFalse();
    expect(cmp.turnPage).not.toHaveBeenCalled();
  });

  it('does nothing with taps on a wide screen, where the controls never hide', () => {
    TestBed.inject(ViewportService).phone.set(false);
    cmp.onZoneTap('next');
    expect(cmp.chromeVisible()).toBeTrue();
    expect(cmp.turnPage).not.toHaveBeenCalled();
  });
});
