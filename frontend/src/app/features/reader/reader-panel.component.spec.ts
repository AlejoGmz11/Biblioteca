import { Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { PanelTab, ReaderPanelComponent } from './reader-panel.component';
import { ReaderTocComponent, ReaderTocItem } from './reader-toc.component';

@Component({
  imports: [ReaderPanelComponent],
  template: `
    <app-reader-panel [tabs]="tabs()" [active]="active()" (selected)="active.set($event)" (closed)="closed = closed + 1">
      <p id="content">Contenido</p>
    </app-reader-panel>
  `
})
class HostComponent {
  tabs = signal<PanelTab[]>(['toc', 'search', 'dictionary']);
  active = signal<PanelTab>('search');
  closed = 0;
}

describe('ReaderPanelComponent', () => {
  let fixture: ComponentFixture<HostComponent>;
  let host: HostComponent;
  const tabs = () => Array.from(fixture.nativeElement.querySelectorAll('[role="tab"]')) as HTMLButtonElement[];

  beforeEach(async () => {
    await TestBed.configureTestingModule({ imports: [HostComponent] }).compileComponents();
    fixture = TestBed.createComponent(HostComponent);
    host = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('shows one tab per section, with the active one selected', () => {
    expect(tabs().map((tab) => tab.textContent?.trim())).toEqual(['Índice', 'Buscar', 'Diccionario']);
    expect(tabs().map((tab) => tab.getAttribute('aria-selected'))).toEqual(['false', 'true', 'false']);
    expect(tabs()[1].getAttribute('aria-controls')).toBe('reader-tabpanel-search');
    expect(fixture.nativeElement.querySelector('[role="tablist"]')).not.toBeNull();
  });

  it('only the active tab is in the tab order', () => {
    expect(tabs().map((tab) => tab.getAttribute('tabindex'))).toEqual(['-1', '0', '-1']);
  });

  it('projects what it is given', () => {
    expect(fixture.nativeElement.querySelector('#content')?.textContent).toBe('Contenido');
  });

  it('has no index tab when the book has no index', () => {
    host.tabs.set(['search', 'dictionary']);
    fixture.detectChanges();

    expect(tabs().map((tab) => tab.textContent?.trim())).toEqual(['Buscar', 'Diccionario']);
  });

  it('selects the tab that is clicked', () => {
    tabs()[2].click();
    fixture.detectChanges();

    expect(host.active()).toBe('dictionary');
  });

  it('moves between tabs with the arrow keys, looping around, and focuses the new one', async () => {
    document.body.appendChild(fixture.nativeElement);
    const list = fixture.nativeElement.querySelector('[role="tablist"]') as HTMLElement;

    const press = (key: string) => {
      list.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
      fixture.detectChanges();
    };

    press('ArrowRight');
    await Promise.resolve();
    expect(host.active()).toBe('dictionary');
    expect(document.activeElement).toBe(tabs()[2]);

    press('ArrowRight');
    expect(host.active()).toBe('toc');

    press('ArrowLeft');
    expect(host.active()).toBe('dictionary');

    press('Home');
    expect(host.active()).toBe('toc');
    press('End');
    expect(host.active()).toBe('dictionary');
    fixture.nativeElement.remove();
  });

  it('ignores the other keys', () => {
    const list = fixture.nativeElement.querySelector('[role="tablist"]') as HTMLElement;

    list.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }));

    expect(host.active()).toBe('search');
  });

  it('closes with its button', () => {
    (fixture.nativeElement.querySelector('button[aria-label="Cerrar panel"]') as HTMLButtonElement).click();

    expect(host.closed).toBe(1);
  });
});

describe('ReaderTocComponent', () => {
  let fixture: ComponentFixture<ReaderTocComponent>;
  const items: ReaderTocItem[] = [
    { label: 'Capítulo 1', level: 0, key: 'c1.xhtml' },
    { label: 'Apartado 1.1', level: 1, key: 'c1.xhtml#a' },
    { label: 'Capítulo 2', level: 0, key: 'c2.xhtml' }
  ];
  const buttons = () => Array.from(fixture.nativeElement.querySelectorAll('button')) as HTMLButtonElement[];

  beforeEach(async () => {
    await TestBed.configureTestingModule({ imports: [ReaderTocComponent] }).compileComponents();
    fixture = TestBed.createComponent(ReaderTocComponent);
    fixture.componentRef.setInput('items', items);
    fixture.detectChanges();
  });

  it('lists the entries, indented by level, with the open chapter marked', () => {
    fixture.componentRef.setInput('current', 2);
    fixture.detectChanges();

    expect(buttons().map((b) => b.textContent?.trim())).toEqual(['Capítulo 1', 'Apartado 1.1', 'Capítulo 2']);
    expect(buttons().map((b) => b.getAttribute('aria-current'))).toEqual([null, null, 'true']);
    expect(buttons()[1].style.paddingLeft).toBe('1.25rem');
    expect(buttons()[0].style.paddingLeft).toBe('0.5rem');
  });

  it('tells which entry was chosen', () => {
    const chosen: ReaderTocItem[] = [];
    fixture.componentInstance.chosen.subscribe((item) => chosen.push(item));

    buttons()[1].click();

    expect(chosen).toEqual([items[1]]);
  });

  it('says so when the book has no index', () => {
    fixture.componentRef.setInput('items', []);
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain('Este libro no incluye índice');
  });
});
