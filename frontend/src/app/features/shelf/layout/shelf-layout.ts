/**
 * Decide en qué lugar de la pared va cada libro terminado. Lógica pura: no usa
 * three.js ni el DOM, solo las repisas y los libros de relleno de `books.json`.
 */
import { ShelfBook } from '../../../core/models';
import { FillerBook, Rgb, RoomData } from '../scene/room-data';

export const UNCATEGORIZED = 'Sin categoría';

/** Ángulo donde empieza la primera categoría: el módulo cercano al entrar, a la derecha. */
const START_THETA = 0.93;
/** Hasta dónde se puede mirar cómodo moviendo la cámara hacia la derecha. */
const END_THETA = 2.45;
/** Filas a la altura de la vista, en orden de lectura; las demás se usan después. */
const MAIN_ROWS = [1.74, 1.36, 0.98];
const EXTRA_ROWS = [0.6, 2.12, 0.22];
/** Filas del piso alto, empezando por las que quedan a la vista desde el pasillo. */
const UPPER_ROWS = [4.06, 3.68, 3.3, 4.44, 2.92, 4.82];
/** Las repisas por encima de esta altura son del balcón. */
const LOWER_LEVEL_TOP = 2.5;
/** Metros libres a cada lado de un libro propio. */
const EDGE = 0.004;
/** Metros de libros genéricos entre una categoría y la siguiente. */
const CATEGORY_GAP = 0.12;

export interface CategoryGroup {
  name: string;
  color: string | null;
  books: ShelfBook[];
}

export interface PlacedBook {
  book: ShelfBook;
  category: string;
  color: string | null;
  shelf: number;
  /** Ángulo del centro del lomo. */
  theta: number;
  /** Altura de la repisa. */
  z: number;
  width: number;
  height: number;
  radius: number;
  lightLow: Rgb;
  lightHigh: Rgb;
}

/** Placa de latón en el borde de la repisa donde empieza una categoría. */
export interface Plate {
  label: string;
  theta: number;
  z: number;
  /** Radio del plano de lomos de su repisa. */
  radius: number;
  width: number;
  light: Rgb;
}

export interface ShelfPlan {
  books: PlacedBook[];
  plates: Plate[];
  /** Libros genéricos que siguen en su lugar. */
  fillers: FillerBook[];
  /** Libros que no entraron en la sala. */
  unplaced: number;
}

const collator = new Intl.Collator('es', { sensitivity: 'base', numeric: true });

/**
 * Categorías en orden alfabético. Un libro con varias va solo en la primera; los
 * que no tienen ninguna quedan al final. Dentro de cada una: sagas y su número,
 * y después autor y título.
 */
export function groupByCategory(books: ShelfBook[]): CategoryGroup[] {
  const groups = new Map<string, CategoryGroup>();
  for (const book of books) {
    const category = [...book.categories].sort((a, b) => collator.compare(a.name, b.name))[0];
    const name = category?.name ?? UNCATEGORIZED;
    const group = groups.get(name) ?? { name, color: category?.color ?? null, books: [] };
    group.books.push(book);
    groups.set(name, group);
  }
  const last = (group: CategoryGroup) => (group.name === UNCATEGORIZED ? 1 : 0);
  return [...groups.values()]
    .sort((a, b) => last(a) - last(b) || collator.compare(a.name, b.name))
    .map((group) => ({ ...group, books: [...group.books].sort(compareBooks) }));
}

function compareBooks(a: ShelfBook, b: ShelfBook): number {
  if (!a.sagaName !== !b.sagaName) {
    return a.sagaName ? -1 : 1;
  }
  return (
    collator.compare(a.sagaName ?? '', b.sagaName ?? '') ||
    (a.sagaOrder ?? Number.MAX_SAFE_INTEGER) - (b.sagaOrder ?? Number.MAX_SAFE_INTEGER) ||
    collator.compare(a.author, b.author) ||
    collator.compare(a.title, b.title)
  );
}

/** Grosor y alto del libro en metros, según sus páginas. */
export function bookSize(book: ShelfBook, rowHeight: number, plankThickness: number): { width: number; height: number } {
  const width = book.pages ? Math.min(0.075, Math.max(0.038, 0.036 + book.pages * 0.00005)) : 0.048;
  const clearance = rowHeight - plankThickness - 0.012;
  // Variación estable por libro para que la fila no quede pareja.
  const variation = ((book.id * 0.6180339887) % 1) * 0.025;
  return { width, height: clearance - variation };
}

export function plateWidth(label: string): number {
  return Math.min(0.36, Math.max(0.15, 0.06 + label.length * 0.014));
}

/**
 * Índices de repisa en el orden en que se llenan: primero todo el piso de abajo y
 * recién cuando no entra más, el de arriba.
 */
export function shelfOrder(data: RoomData): number[] {
  const shelves = data.shelves.map(([t0, , z], index) => ({ index, t0, z }));
  const inView = (t0: number) => t0 >= START_THETA && t0 < END_THETA;
  const bays = [...new Set(shelves.map((s) => s.t0))].sort((a, b) => a - b);
  // Primero los módulos visibles, de izquierda a derecha; después los que siguen
  // a la derecha y por último los de la izquierda.
  const front = bays.filter(inView);
  const rest = [...bays.filter((t) => t >= END_THETA), ...bays.filter((t) => t < START_THETA).reverse()];

  const order: number[] = [];
  const take = (bayList: number[], rows: number[]) => {
    for (const bay of bayList) {
      for (const row of rows) {
        const shelf = shelves.find((s) => s.t0 === bay && Math.abs(s.z - row) < 0.01);
        if (shelf) {
          order.push(shelf.index);
        }
      }
    }
  };
  take(front, MAIN_ROWS);
  take(front, EXTRA_ROWS);
  take(rest, [...MAIN_ROWS, ...EXTRA_ROWS]);
  take(front, UPPER_ROWS);
  take(rest, UPPER_ROWS);
  return order;
}

export function planShelves(data: RoomData, books: ShelfBook[]): ShelfPlan {
  const order = shelfOrder(data);
  const placed: PlacedBook[] = [];
  const plates: Plate[] = [];
  const radiusOf = (shelf: number) =>
    data.shelves[shelf][2] < LOWER_LEVEL_TOP ? data.room.spineRadius : data.room.upperSpineRadius;
  const fillersByShelf = new Map<number, FillerBook[]>();
  for (const filler of data.books) {
    const list = fillersByShelf.get(filler[0]) ?? [];
    list.push(filler);
    fillersByShelf.set(filler[0], list);
  }

  let slot = 0; // posición dentro de `order`
  let cursor = 0; // metros ocupados en la repisa actual
  let unplaced = 0;
  const length = (shelf: number) => (data.shelves[shelf][1] - data.shelves[shelf][0]) * radiusOf(shelf);
  const nextShelf = () => {
    slot++;
    cursor = 0;
  };

  for (const group of groupByCategory(books)) {
    const plate = plateWidth(group.name);
    let start: { shelf: number; at: number } | null = null;
    let end = 0;
    for (const book of group.books) {
      const { width, height } = bookSize(book, data.room.rowHeight, data.room.plankThickness);
      // La placa y el primer libro tienen que quedar en la misma repisa.
      const needed = () => (start ? width : Math.max(width, plate)) + EDGE * 2;
      while (slot < order.length && cursor + needed() > length(order[slot])) {
        nextShelf();
      }
      if (slot >= order.length) {
        unplaced++;
        continue;
      }
      const shelf = order[slot];
      const [t0, , z] = data.shelves[shelf];
      const radius = radiusOf(shelf);
      const at = cursor + EDGE;
      const theta = t0 + (at + width / 2) / radius;
      const light = lightAt(fillersByShelf.get(shelf) ?? [], theta);
      start ??= { shelf, at };
      placed.push({
        book,
        category: group.name,
        color: group.color,
        shelf,
        theta,
        z,
        width,
        height,
        radius,
        lightLow: light.low,
        lightHigh: light.high
      });
      cursor = at + width + EDGE;
      end = cursor;
    }
    if (start) {
      const [t0, , z] = data.shelves[start.shelf];
      const radius = radiusOf(start.shelf);
      const theta = t0 + (start.at + plate / 2) / radius;
      plates.push({
        label: group.name,
        theta,
        z,
        radius,
        width: plate,
        light: lightAt(fillersByShelf.get(start.shelf) ?? [], theta).low
      });
      // Si la categoría siguió en otra repisa, la placa ya quedó atrás.
      const sameShelf = slot < order.length && order[slot] === start.shelf;
      cursor = Math.max(end, sameShelf ? start.at + plate : 0) + CATEGORY_GAP;
    }
  }

  return { books: placed, plates, fillers: withoutOverlaps(data.books, placed), unplaced };
}

/** Luz del libro genérico más cercano en esa repisa. */
function lightAt(fillers: FillerBook[], theta: number): { low: Rgb; high: Rgb } {
  let best: FillerBook | undefined;
  for (const filler of fillers) {
    if (!filler[9] && (!best || Math.abs(filler[1] - theta) < Math.abs(best[1] - theta))) {
      best = filler;
    }
  }
  return best
    ? { low: [best[12], best[13], best[14]], high: [best[15], best[16], best[17]] }
    : { low: [0.25, 0.22, 0.18], high: [0.25, 0.22, 0.18] };
}

/** Tramo de ángulo que ocupa un libro genérico (los inclinados se extienden a la derecha). */
export function fillerSpan(filler: FillerBook): [number, number] {
  const [, theta, , width, height, radius, , , lean, flat] = filler;
  const half = width / 2 / radius;
  const extra = flat ? 0 : (height * Math.sin(lean)) / radius;
  return [theta - half, theta + half + extra];
}

function withoutOverlaps(fillers: FillerBook[], placed: PlacedBook[]): FillerBook[] {
  const taken = new Map<number, [number, number][]>();
  for (const item of placed) {
    const half = (item.width / 2 + EDGE) / item.radius;
    const list = taken.get(item.shelf) ?? [];
    list.push([item.theta - half, item.theta + half]);
    taken.set(item.shelf, list);
  }
  return fillers.filter((filler) => {
    const [from, to] = fillerSpan(filler);
    return !(taken.get(filler[0]) ?? []).some(([a, b]) => from < b && to > a);
  });
}
