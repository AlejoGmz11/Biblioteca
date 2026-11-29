import { DARK_INK, GOLD, dominantColor, inkFor } from './cover-color';
import { Rgb } from './room-data';

const WIDTH = 48;
const HEIGHT = 72;

/** Píxeles RGBA de una portada de prueba. */
function image(paint: (x: number, y: number) => number[]): number[] {
  const pixels: number[] = [];
  for (let y = 0; y < HEIGHT; y++) {
    for (let x = 0; x < WIDTH; x++) {
      const [r, g, b, a = 255] = paint(x, y);
      pixels.push(r, g, b, a);
    }
  }
  return pixels;
}

const middle = (x: number, y: number) => x >= 10 && x < 38 && y >= 15 && y < 57;
const color = (pixels: number[]) => dominantColor(pixels, WIDTH, HEIGHT);

describe('color de la portada', () => {
  it('toma el fondo y no la ilustración del centro', () => {
    expect(color(image((x, y) => (middle(x, y) ? [230, 200, 40] : [20, 40, 90])))).toEqual([20, 40, 90]);
  });

  it('suma los tonos de un fondo con degradé antes de compararlo', () => {
    // El bloque amarillo liso es el color exacto más repetido, pero el fondo azul domina.
    const [r, g, b] = color(image((x, y) => (middle(x, y) ? [230, 200, 40] : [20, 40, 70 + y])))!;
    expect([r, g]).toEqual([20, 40]);
    expect(b).toBeGreaterThan(69);
    expect(b).toBeLessThan(142);
  });

  it('ignora el borde blanco de un escaneo', () => {
    const framed = (x: number, y: number) => x < 2 || x >= WIDTH - 2 || y < 3 || y >= HEIGHT - 3;
    expect(color(image((x, y) => (framed(x, y) ? [255, 255, 255] : [120, 10, 20])))).toEqual([120, 10, 20]);
  });

  it('no inventa un color si la imagen es transparente', () => {
    expect(color(image(() => [255, 0, 0, 0]))).toBeNull();
  });

  it('escribe en dorado sobre fondos oscuros y en oscuro sobre claros', () => {
    const dark: Rgb[] = [[0, 0, 0], [20, 40, 90], [120, 10, 20]];
    const light: Rgb[] = [[255, 255, 255], [240, 230, 200], [245, 158, 11]];
    expect(dark.map(inkFor)).toEqual([GOLD, GOLD, GOLD]);
    expect(light.map(inkFor)).toEqual([DARK_INK, DARK_INK, DARK_INK]);
  });
});
