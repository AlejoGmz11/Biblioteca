import { wrapText } from './cover-texture';
import { MAX_PITCH, MAX_ZOOM, MIN_ZOOM, bezier, clampPitch, clampZoom, easeInOut, frameBook } from './inspect-math';

const book = { width: 0.24, height: 0.31 };

describe('vista de inspección', () => {
  it('empieza y termina la animación en los extremos', () => {
    expect(easeInOut(0)).toBe(0);
    expect(easeInOut(0.5)).toBeCloseTo(0.5);
    expect(easeInOut(1)).toBe(1);
    expect(bezier(1, 5, 3, 0)).toBe(1);
    expect(bezier(1, 5, 3, 1)).toBe(3);
  });

  it('limita el acercamiento y la inclinación', () => {
    expect(clampZoom(9)).toBe(MAX_ZOOM);
    expect(clampZoom(0.1)).toBe(MIN_ZOOM);
    expect(clampPitch(-9)).toBe(-MAX_PITCH);
  });

  it('aleja el libro para que entre en una pantalla angosta', () => {
    const wide = frameBook(book, { width: 1400, height: 800 }, 60, { left: 0, bottom: 0 });
    const narrow = frameBook(book, { width: 360, height: 800 }, 60, { left: 0, bottom: 0 });

    expect(narrow.distance).toBeGreaterThan(wide.distance);
  });

  it('corre el libro fuera del panel lateral o inferior', () => {
    const side = frameBook(book, { width: 1400, height: 800 }, 60, { left: 350, bottom: 0 });
    const below = frameBook(book, { width: 400, height: 800 }, 60, { left: 0, bottom: 300 });

    expect(side.right).toBeGreaterThan(0);
    expect(side.up).toBe(0);
    expect(below.up).toBeGreaterThan(0);
  });
});

describe('wrapText', () => {
  const measure = (line: string) => line.length;

  it('corta por palabras sin pasar el ancho', () => {
    expect(wrapText('uno dos tres cuatro', measure, 8, 5)).toEqual(['uno dos', 'tres', 'cuatro']);
  });

  it('termina en puntos suspensivos cuando no entra', () => {
    const lines = wrapText('uno dos tres cuatro cinco seis', measure, 8, 2);

    expect(lines.length).toBe(2);
    expect(lines[1].endsWith('…')).toBeTrue();
  });

  it('no devuelve líneas para un texto vacío', () => {
    expect(wrapText('   ', measure, 8, 2)).toEqual([]);
  });
});
