import { formatDate, formatNumber } from '@angular/common';
import { LOCALE_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { appConfig } from './app.config';

describe('appConfig', () => {
  it('formats dates and numbers in Spanish', () => {
    spyOn(console, 'warn'); // sin SSR, la hidratación avisa NG0505
    TestBed.configureTestingModule({ providers: appConfig.providers });
    const locale = TestBed.inject(LOCALE_ID);

    expect(locale).toBe('es');
    expect(formatDate('2026-12-01', 'mediumDate', locale)).toBe('1 dic 2026');
    expect(formatNumber(12345.6, locale)).toBe('12.345,6');
  });
});
