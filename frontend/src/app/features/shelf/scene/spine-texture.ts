/** Dibuja en canvas los lomos de los libros propios y las placas de categoría. */
import { CanvasTexture, SRGBColorSpace } from 'three';
import { ShelfBook } from '../../../core/models';
import { GOLD, grainFor, inkFor } from './cover-color';
import { Rgb } from './room-data';

const SERIF = 'Georgia, "Times New Roman", serif';
const SPINE_HEIGHT = 768;

/** Cueros para las categorías sin color. */
const LEATHERS = ['#6e2428', '#2c3a52', '#34463a', '#70472a', '#5a3a52', '#7c5a24', '#24505a', '#7a3a24'];

function hash(text: string): number {
  let value = 7;
  for (const char of text) {
    value = (value * 31 + char.codePointAt(0)!) % 1000003;
  }
  return value;
}

/**
 * Color de cuero del lomo: el de la categoría, oscurecido para que se lea el dorado,
 * con una variación leve por libro.
 */
export function leatherColor(color: string | null, category: string, bookId: number): [number, number, number] {
  const hex = color && /^#[0-9a-f]{6}$/i.test(color) ? color : LEATHERS[hash(category) % LEATHERS.length];
  const base = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  // Se mezcla con gris para bajar la saturación y con marrón para envejecerlo.
  const gray = 0.2126 * base[0] + 0.7152 * base[1] + 0.0722 * base[2];
  const aged = base.map((channel, i) => (channel * 0.72 + gray * 0.28) * 0.68 + [52, 30, 18][i] * 0.32);
  const luminance = (0.2126 * aged[0] + 0.7152 * aged[1] + 0.0722 * aged[2]) / 255;
  const darken = Math.min(1, 0.24 / Math.max(luminance, 0.01));
  const jitter = 0.88 + ((bookId * 0.7548776662) % 1) * 0.24;
  return aged.map((channel) => Math.round(Math.min(255, channel * darken * jitter))) as [number, number, number];
}

export function romanNumeral(value: number): string {
  const symbols: [number, string][] = [[1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'], [90, 'XC'],
    [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']];
  let rest = Math.max(0, Math.floor(value));
  let result = '';
  for (const [amount, symbol] of symbols) {
    while (rest >= amount) {
      result += symbol;
      rest -= amount;
    }
  }
  return result;
}

function surface(width: number, height: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return [canvas, canvas.getContext('2d')!];
}

function asTexture(canvas: HTMLCanvasElement, anisotropy: number): CanvasTexture {
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = anisotropy;
  return texture;
}

/**
 * Lomo con título (de abajo hacia arriba), apellido del autor y número de saga.
 * `leather` es su color de fondo y `ratio`, el ancho / alto del libro.
 */
export function spineTexture(book: ShelfBook, leather: Rgb, ratio: number, anisotropy: number): CanvasTexture {
  const width = Math.round(Math.min(192, Math.max(96, SPINE_HEIGHT * ratio)));
  const [canvas, context] = surface(width, SPINE_HEIGHT);
  const [r, g, b] = leather;
  context.fillStyle = `rgb(${r},${g},${b})`;
  context.fillRect(0, 0, width, SPINE_HEIGHT);
  wear(context, width, SPINE_HEIGHT, book.id, grainFor(leather));

  const ink = inkFor(leather);
  context.fillStyle = ink;
  for (const [y, thickness] of [[24, 7], [38, 3], [524, 3], [728, 3], [738, 7]]) {
    context.fillRect(0, y, width, thickness);
  }

  context.textAlign = 'center';
  context.textBaseline = 'middle';
  // La sombra oscura solo ayuda a las letras doradas.
  context.shadowColor = ink === GOLD ? 'rgba(0,0,0,0.65)' : 'transparent';
  context.shadowOffsetX = 2;
  context.shadowOffsetY = 2;

  let titleTop = 56;
  if (book.sagaName && book.sagaOrder) {
    const numeral = romanNumeral(book.sagaOrder);
    context.font = `bold ${Math.min(width * 0.42, (width * 0.9) / (numeral.length * 0.6))}px ${SERIF}`;
    context.fillText(numeral, width / 2, 84);
    titleTop = 120;
  }
  verticalText(context, book.title.toUpperCase(), width, titleTop, 510, 0.56);
  const surname = book.author.trim().split(/\s+/).pop() ?? '';
  // El apellido admite letra más chica antes de recortarse.
  verticalText(context, surname.toUpperCase(), width, 534, 724, 0.34, 17);
  return asTexture(canvas, anisotropy);
}

/** Escribe `text` girado, entre las alturas `top` y `bottom`, en una o dos líneas. */
function verticalText(
  context: CanvasRenderingContext2D,
  text: string,
  width: number,
  top: number,
  bottom: number,
  maxScale: number,
  smallest = 24
): void {
  const room = bottom - top - 12;
  const font = (size: number) => (context.font = `bold ${size}px ${SERIF}`);
  const fit = (lines: string[], maxSize: number) => {
    font(maxSize);
    const longest = Math.max(...lines.map((line) => context.measureText(line).width));
    return Math.min(maxSize, (maxSize * room) / Math.max(longest, 1));
  };

  let lines = [text];
  let size = fit(lines, width * maxScale);
  const words = text.split(' ');
  if (size < width * 0.34 && words.length > 1) {
    // Corte que deja las dos líneas lo más parejas posible.
    const options = words.slice(1).map((_, i) => [words.slice(0, i + 1).join(' '), words.slice(i + 1).join(' ')]);
    const best = options.reduce((a, b) => (Math.max(a[0].length, a[1].length) <= Math.max(b[0].length, b[1].length) ? a : b));
    const doubled = fit(best, width * 0.38);
    if (doubled > size) {
      lines = best;
      size = doubled;
    }
  }
  // Por debajo de este tamaño no se lee: se recorta con puntos suspensivos.
  const minimum = Math.min(smallest, width * 0.22);
  if (size < minimum) {
    size = minimum;
    font(size);
    lines = lines.map((line) => {
      let short = line;
      while (short.length > 1 && context.measureText(`${short}…`).width > room) {
        short = short.slice(0, -1);
      }
      return short === line ? line : `${short.trimEnd()}…`;
    });
  }

  font(size);
  context.save();
  context.translate(width / 2, (top + bottom) / 2);
  context.rotate(-Math.PI / 2);
  lines.forEach((line, i) => context.fillText(line, 0, (i - (lines.length - 1) / 2) * size * 1.12));
  context.restore();
}

/** Grano y manchas de cuero usado, estables para cada libro. */
function wear(context: CanvasRenderingContext2D, width: number, height: number, seed: number, strength: number): void {
  let state = seed * 7919 + 17;
  const random = () => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296;
  };
  for (const [count, min, max, alpha] of [[14, 8, 30, 0.06], [500, 1.5, 4, 0.14], [1400, 0.5, 1.5, 0.2]]) {
    for (let i = 0; i < count; i++) {
      const tone = random() < 0.6 ? 0 : 255;
      context.fillStyle = `rgba(${tone},${tone},${tone},${alpha * strength * random()})`;
      context.beginPath();
      context.arc(random() * width, random() * height, min + random() * (max - min), 0, Math.PI * 2);
      context.fill();
    }
  }
}

/** Placa de latón grabada. `ratio` es ancho / alto. */
export function plateTexture(label: string, ratio: number, anisotropy: number): CanvasTexture {
  const height = 96;
  const width = Math.round(height * ratio);
  const [canvas, context] = surface(width, height);
  const brass = context.createLinearGradient(0, 0, width, height);
  brass.addColorStop(0, '#8d6a2f');
  brass.addColorStop(0.45, '#e6c987');
  brass.addColorStop(1, '#9a763a');
  context.fillStyle = brass;
  context.fillRect(0, 0, width, height);
  context.strokeStyle = '#4a3512';
  context.lineWidth = 4;
  context.strokeRect(7, 7, width - 14, height - 14);
  context.fillStyle = '#4a3512';
  for (const x of [22, width - 22]) {
    context.beginPath();
    context.arc(x, height / 2, 5, 0, Math.PI * 2);
    context.fill();
  }

  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.fillStyle = '#241605';
  const text = label.toUpperCase();
  context.font = `bold 52px ${SERIF}`;
  const size = Math.min(52, (52 * (width - 80)) / context.measureText(text).width);
  context.font = `bold ${size}px ${SERIF}`;
  context.fillText(text, width / 2, height / 2 + 2);
  return asTexture(canvas, anisotropy);
}
