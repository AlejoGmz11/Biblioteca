/** Colores que toman el lomo y la contratapa a partir de la portada. */
import { Rgb } from './room-data';

export const GOLD = '#f2d592';
export const DARK_INK = '#1c1208';

const SAMPLE_WIDTH = 48;
const SAMPLE_HEIGHT = 72;
/** Filo que se ignora: las portadas escaneadas suelen traer un borde blanco. */
const SCAN_EDGE = 0.04;
/** Hasta esta distancia del borde un píxel pesa doble: es el fondo que sigue en el lomo. */
const RING = 0.16;
/** Por encima de esta luminancia la tinta oscura contrasta más que el dorado. */
const LIGHT_BACKGROUND = 0.155;

/** Dorado sobre fondos oscuros y tinta casi negra sobre los claros. */
export function inkFor(color: Rgb): string {
  const [r, g, b] = color.map((channel) => {
    const value = channel / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > LIGHT_BACKGROUND ? DARK_INK : GOLD;
}

/** Intensidad del grano: sobre fondos claros las manchas parecen suciedad. */
export function grainFor(color: Rgb): number {
  return inkFor(color) === GOLD ? 1 : 0.25;
}

/** Color predominante de una portada; `null` si es toda transparente. */
export function coverColor(image: CanvasImageSource): Rgb | null {
  const canvas = document.createElement('canvas');
  canvas.width = SAMPLE_WIDTH;
  canvas.height = SAMPLE_HEIGHT;
  const context = canvas.getContext('2d', { willReadFrequently: true })!;
  context.drawImage(image, 0, 0, SAMPLE_WIDTH, SAMPLE_HEIGHT);
  const { data } = context.getImageData(0, 0, SAMPLE_WIDTH, SAMPLE_HEIGHT);
  return dominantColor(data, SAMPLE_WIDTH, SAMPLE_HEIGHT);
}

/** Color predominante de los píxeles RGBA de una imagen, dando más peso al contorno. */
export function dominantColor(pixels: ArrayLike<number>, width: number, height: number): Rgb | null {
  // Casilleros de 16 niveles por canal: [peso, suma de r, de g, de b].
  const bins = new Map<number, number[]>();
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const edge = Math.min(Math.min(x + 0.5, width - x - 0.5) / width, Math.min(y + 0.5, height - y - 0.5) / height);
      const i = (y * width + x) * 4;
      if (edge < SCAN_EDGE || pixels[i + 3] < 128) {
        continue;
      }
      const weight = edge < RING ? 2 : 1;
      const key = ((pixels[i] >> 4) << 8) | ((pixels[i + 1] >> 4) << 4) | (pixels[i + 2] >> 4);
      const bin = bins.get(key) ?? [0, 0, 0, 0];
      bins.set(key, [
        bin[0] + weight,
        bin[1] + pixels[i] * weight,
        bin[2] + pixels[i + 1] * weight,
        bin[3] + pixels[i + 2] * weight
      ]);
    }
  }

  // Un fondo con degradé o grano cae en casilleros vecinos: se suman antes de elegir.
  let best = [0, 0, 0, 0];
  for (const key of bins.keys()) {
    const total = [0, 0, 0, 0];
    for (const r of [-1, 0, 1]) {
      for (const g of [-1, 0, 1]) {
        for (const b of [-1, 0, 1]) {
          const [red, green, blue] = [(key >> 8) + r, ((key >> 4) & 15) + g, (key & 15) + b];
          if ([red, green, blue].every((level) => level >= 0 && level <= 15)) {
            bins.get((red << 8) | (green << 4) | blue)?.forEach((value, i) => (total[i] += value));
          }
        }
      }
    }
    if (total[0] > best[0]) {
      best = total;
    }
  }
  const [weight, r, g, b] = best;
  return weight ? [Math.round(r / weight), Math.round(g / weight), Math.round(b / weight)] : null;
}
