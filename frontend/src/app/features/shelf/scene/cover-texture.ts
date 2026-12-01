/** Portada, contratapa y cantos del libro que se inspecciona. */
import { CanvasTexture, SRGBColorSpace } from 'three';
import { ShelfBook } from '../../../core/models';
import { GOLD, grainFor, inkFor } from './cover-color';
import { Rgb } from './room-data';

const SERIF = 'Georgia, "Times New Roman", serif';
const CREAM = '#efe4cc';
export const COVER_WIDTH = 640;
export const COVER_HEIGHT = 970;

/**
 * Reparte `text` en líneas que no superen `maxWidth`. Si no entra en `maxLines`,
 * la última termina en puntos suspensivos.
 */
export function wrapText(
  text: string,
  measure: (line: string) => number,
  maxWidth: number,
  maxLines: number
): string[] {
  const lines: string[] = [];
  let line = '';
  const words = text.trim().split(/\s+/).filter(Boolean);
  for (let i = 0; i < words.length; i++) {
    const candidate = line ? `${line} ${words[i]}` : words[i];
    if (!line || measure(candidate) <= maxWidth) {
      line = candidate;
      continue;
    }
    lines.push(line);
    line = words[i];
    if (lines.length === maxLines) {
      let last = lines[maxLines - 1];
      while (last.length > 1 && measure(`${last}…`) > maxWidth) {
        last = last.slice(0, -1);
      }
      lines[maxLines - 1] = `${last.trimEnd()}…`;
      return lines;
    }
  }
  if (line) {
    lines.push(line);
  }
  return lines;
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

function leatherBase(context: CanvasRenderingContext2D, [r, g, b]: Rgb, seed: number): void {
  context.fillStyle = `rgb(${r},${g},${b})`;
  context.fillRect(0, 0, COVER_WIDTH, COVER_HEIGHT);
  const strength = grainFor([r, g, b]);
  let state = seed * 6151 + 3;
  const random = () => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296;
  };
  // Manchas amplias sin borde, para que parezcan desgaste y no gotas.
  for (let i = 0; i < 26; i++) {
    const x = random() * COVER_WIDTH;
    const y = random() * COVER_HEIGHT;
    const radius = 70 + random() * 190;
    const tone = random() < 0.65 ? 0 : 255;
    const blot = context.createRadialGradient(x, y, 0, x, y, radius);
    blot.addColorStop(0, `rgba(${tone},${tone},${tone},${(0.04 + random() * 0.07) * strength})`);
    blot.addColorStop(1, `rgba(${tone},${tone},${tone},0)`);
    context.fillStyle = blot;
    context.fillRect(x - radius, y - radius, radius * 2, radius * 2);
  }
  // Grano del cuero.
  for (const [count, min, max, alpha] of [[900, 1.5, 4, 0.12], [4000, 0.5, 1.6, 0.18]]) {
    for (let i = 0; i < count; i++) {
      const tone = random() < 0.6 ? 0 : 255;
      context.fillStyle = `rgba(${tone},${tone},${tone},${alpha * strength * random()})`;
      context.beginPath();
      context.arc(random() * COVER_WIDTH, random() * COVER_HEIGHT, min + random() * (max - min), 0, Math.PI * 2);
      context.fill();
    }
  }
}

function frame(context: CanvasRenderingContext2D, ink: string): void {
  context.strokeStyle = ink;
  context.lineWidth = 7;
  context.strokeRect(34, 34, COVER_WIDTH - 68, COVER_HEIGHT - 68);
  context.lineWidth = 2;
  context.strokeRect(50, 50, COVER_WIDTH - 100, COVER_HEIGHT - 100);
}

/** Texto centrado en varias líneas; devuelve la altura que ocupó. */
function paragraph(
  context: CanvasRenderingContext2D,
  text: string,
  top: number,
  size: number,
  maxLines: number,
  style = 'bold'
): number {
  context.font = `${style} ${size}px ${SERIF}`;
  const lines = wrapText(text, (line) => context.measureText(line).width, COVER_WIDTH - 150, maxLines);
  lines.forEach((line, i) => context.fillText(line, COVER_WIDTH / 2, top + i * size * 1.25, COVER_WIDTH - 130));
  return lines.length * size * 1.25;
}

/** La portada real si hay imagen; si no, una encuadernación con título y autor. */
export function frontCover(
  book: ShelfBook,
  leather: Rgb,
  image: CanvasImageSource & { width: number; height: number } | null,
  anisotropy: number
): CanvasTexture {
  const [canvas, context] = surface(COVER_WIDTH, COVER_HEIGHT);
  if (image) {
    // Llena la tapa recortando lo que sobre, sin deformar.
    const scale = Math.max(COVER_WIDTH / image.width, COVER_HEIGHT / image.height);
    const width = image.width * scale;
    const height = image.height * scale;
    context.drawImage(image, (COVER_WIDTH - width) / 2, (COVER_HEIGHT - height) / 2, width, height);
    // Sombra de la bisagra junto al lomo.
    const hinge = context.createLinearGradient(0, 0, 60, 0);
    hinge.addColorStop(0, 'rgba(0,0,0,0.35)');
    hinge.addColorStop(0.5, 'rgba(255,255,255,0.12)');
    hinge.addColorStop(1, 'rgba(0,0,0,0)');
    context.fillStyle = hinge;
    context.fillRect(0, 0, 60, COVER_HEIGHT);
    return asTexture(canvas, anisotropy);
  }

  leatherBase(context, leather, book.id);
  const ink = inkFor(leather);
  frame(context, ink);
  context.fillStyle = ink;
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.shadowColor = ink === GOLD ? 'rgba(0,0,0,0.6)' : 'transparent';
  context.shadowOffsetY = 3;
  const size = book.title.length > 40 ? 52 : 68;
  paragraph(context, book.title.toUpperCase(), 230, size, 6);
  context.fillRect(COVER_WIDTH / 2 - 90, 710, 180, 4);
  paragraph(context, book.author, 780, 38, 3, 'italic');
  return asTexture(canvas, anisotropy);
}

/** Contratapa con la sinopsis y los datos de la lectura. */
export function backCover(
  book: ShelfBook,
  leather: Rgb,
  description: string | null,
  anisotropy: number
): CanvasTexture {
  const [canvas, context] = surface(COVER_WIDTH, COVER_HEIGHT);
  leatherBase(context, leather, book.id + 1);
  const ink = inkFor(leather);
  frame(context, ink);
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.fillStyle = ink;
  const heading = paragraph(context, book.title, 110, 38, 3);
  context.fillRect(COVER_WIDTH / 2 - 60, 110 + heading, 120, 3);

  context.fillStyle = ink === GOLD ? CREAM : ink;
  const top = 160 + heading;
  const lines = Math.floor((820 - top) / 35);
  paragraph(context, description?.trim() || book.author, top, 28, lines, '');

  context.fillStyle = ink;
  const details = [
    book.pages ? `${book.pages} páginas` : null,
    book.rating ? `★ ${book.rating.toLocaleString('es')} de 5` : null
  ]
    .filter(Boolean)
    .join('  ·  ');
  paragraph(context, details, 870, 28, 1);
  return asTexture(canvas, anisotropy);
}

/** Hojas apiladas; `vertical` indica hacia dónde corren las líneas. */
export function pagesTexture(vertical: boolean): CanvasTexture {
  const [canvas, context] = surface(256, 256);
  context.fillStyle = '#e6d8b6';
  context.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 256; i += 2) {
    context.fillStyle = `rgba(90,66,30,${0.1 + ((i * 37) % 17) / 70})`;
    if (vertical) {
      context.fillRect(i, 0, 1, 256);
    } else {
      context.fillRect(0, i, 256, 1);
    }
  }
  return asTexture(canvas, 4);
}
