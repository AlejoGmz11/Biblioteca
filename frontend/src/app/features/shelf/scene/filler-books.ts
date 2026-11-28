import { BufferGeometry } from 'three';
import { BACK_DEPTH, QuadBuffer, SEGMENTS, lightAtHeight, mix, placer, spineProfile, tint } from './book-geometry';
import { FillerBook, Rgb, RoomData } from './room-data';

/** Ajustes para que los libros se integren con la sala horneada. */
const BRIGHTNESS = 0.74;
const DESATURATION = 0.16;

function muted([r, g, b]: Rgb): Rgb {
  const gray = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return mix([r, g, b], [gray, gray, gray], DESATURATION);
}

/**
 * Geometría de todos los libros genéricos en una sola malla, con la luz horneada
 * aplicada como color de vértice.
 */
export function buildFillerBooks(data: RoomData, books: FillerBook[] = data.books): BufferGeometry {
  const buffer = new QuadBuffer();
  books.forEach((book) => addBook(buffer, data, book));
  return buffer.build();
}

function addBook(buffer: QuadBuffer, data: RoomData, book: FillerBook): void {
  const [, theta, z, width, height, radius, bulge, colorIndex, lean, flat, label, bands] = book;
  const lightLow: Rgb = [book[12] * BRIGHTNESS, book[13] * BRIGHTNESS, book[14] * BRIGHTNESS];
  const lightHigh: Rgb = [book[15] * BRIGHTNESS, book[16] * BRIGHTNESS, book[17] * BRIGHTNESS];
  const color = muted(data.palette[colorIndex]);
  const spot = { theta, z, width, height, radius, bulge, lean };
  const place = placer(spot);
  // Desfase de la textura de desgaste según la posición, para que no se repita entre
  // vecinos ni cambie cuando se quitan libros.
  const shift = (theta * 61.8 + z * 7.3) % 1;
  const lightAt = (h: number) => lightAtHeight(lightLow, lightHigh, h, height);

  /** Franja que sigue la curva del lomo entre las alturas h0 y h1. */
  const strip = (h0: number, h1: number, base: Rgb, widthScale: number, offset: number, gain: number) => {
    const profile = spineProfile(spot, widthScale, offset);
    for (let k = 0; k < SEGMENTS; k++) {
      const a = profile[k];
      const b = profile[k + 1];
      buffer.quad(
        [place(a.u, a.v, h0), place(b.u, b.v, h0), place(b.u, b.v, h1), place(a.u, a.v, h1)],
        [
          tint(base, lightAt(h0), a.shade * gain),
          tint(base, lightAt(h0), b.shade * gain),
          tint(base, lightAt(h1), b.shade * gain),
          tint(base, lightAt(h1), a.shade * gain)
        ],
        [
          [shift + a.t * 0.18, h0 * 2],
          [shift + b.t * 0.18, h0 * 2],
          [shift + b.t * 0.18, h1 * 2],
          [shift + a.t * 0.18, h1 * 2]
        ]
      );
    }
  };

  strip(0, height, color, 1, 0, 1);

  // Costados y tapa superior.
  const front = spineProfile(spot);
  const flatUv: [number, number][] = [[shift, 0], [shift + 0.2, 0], [shift + 0.2, 0.5], [shift, 0.5]];
  for (const edge of [front[0], front[SEGMENTS]]) {
    const low = tint(color, lightAt(0), 0.42);
    const high = tint(color, lightAt(height), 0.42);
    buffer.quad(
      [place(edge.u, edge.v, 0), place(edge.u, BACK_DEPTH, 0), place(edge.u, BACK_DEPTH, height), place(edge.u, edge.v, height)],
      [low, low, high, high],
      flatUv
    );
  }
  const paper = data.palette[data.palette.length - 1];
  for (let k = 0; k < SEGMENTS; k++) {
    const a = front[k];
    const b = front[k + 1];
    const edge = tint(color, lightHigh, 0.7);
    const pages = tint(paper, lightHigh, 0.35);
    buffer.quad(
      [place(a.u, a.v, height), place(b.u, b.v, height), place(b.u, BACK_DEPTH, height), place(a.u, BACK_DEPTH, height)],
      [edge, edge, pages, pages],
      flatUv
    );
  }

  if (flat) {
    return;
  }
  for (let i = 0; i < bands.length; i += 2) {
    const h0 = bands[i] * height;
    strip(h0, h0 + bands[i + 1], data.gold, 0.97, 0.0009, 1.35);
  }
  if (label) {
    const low = label[1] * height;
    strip(low, low + height * 0.17, data.palette[label[0]], 0.97, 0.0006, 1);
    for (const at of [0.05, 0.1]) {
      strip(low + height * at, low + height * (at + 0.008), data.gold, 0.97, 0.0014, 1.35);
    }
  }
}
