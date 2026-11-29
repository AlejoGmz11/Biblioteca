import { ShelfBook } from '../../../core/models';
import { FillerBook, RoomData } from '../scene/room-data';
import {
  PlacedBook,
  UNCATEGORIZED,
  bookSize,
  fillerSpan,
  groupByCategory,
  planShelves,
  shelfOrder
} from './shelf-layout';

let nextId = 0;

function book(title: string, categories: string[] = [], extra: Partial<ShelfBook> = {}): ShelfBook {
  return {
    id: ++nextId,
    title,
    author: 'Autor',
    pages: 300,
    categories: categories.map((name) => ({ name, color: '#112233' })),
    sagaName: null,
    sagaOrder: null,
    imageUrl: null,
    imagePath: null,
    rating: null,
    endDate: null,
    ...extra
  };
}

const RADIUS = 4.3;
const UPPER_RADIUS = 4.75;
const BAYS = [0.1, 0.4, 0.7, 1.0, 1.3];
const ROWS = [0.22, 0.6, 0.98, 1.36, 1.74, 2.12, 2.92];

/** Sala reducida: cinco módulos con todas las filas y un libro genérico cada 5 cm. */
function room(): RoomData {
  const shelves: [number, number, number][] = BAYS.flatMap((t0) =>
    ROWS.map((z): [number, number, number] => [t0, t0 + 0.26, z])
  );
  const books = shelves.flatMap(([t0, t1, z], shelf) => {
    const fillers: FillerBook[] = [];
    for (let theta = t0 + 0.006; theta < t1 - 0.006; theta += 0.05 / RADIUS) {
      fillers.push([shelf, theta, z, 0.045, 0.28, RADIUS, 0.004, 0, 0, 0, null, [], 0.3, 0.2, 0.1, 0.4, 0.3, 0.2]);
    }
    return fillers;
  });
  const measures = { spineRadius: RADIUS, upperSpineRadius: UPPER_RADIUS, rowHeight: 0.38, plankThickness: 0.04 };
  return { room: measures, shelves, books } as unknown as RoomData;
}

const span = (placed: PlacedBook): [number, number] => [
  placed.theta - placed.width / 2 / placed.radius,
  placed.theta + placed.width / 2 / placed.radius
];

describe('groupByCategory', () => {
  it('ordena las categorías alfabéticamente y deja "Sin categoría" al final', () => {
    const groups = groupByCategory([book('a'), book('b', ['Novela']), book('c', ['Ensayo']), book('d', ['Épica'])]);

    expect(groups.map((g) => g.name)).toEqual(['Ensayo', 'Épica', 'Novela', UNCATEGORIZED]);
  });

  it('pone cada libro una sola vez, en su primera categoría por orden alfabético', () => {
    const groups = groupByCategory([book('a', ['Terror', 'Clásicos'])]);

    expect(groups.map((g) => [g.name, g.books.length])).toEqual([['Clásicos', 1]]);
  });

  it('ordena por saga y número, y después por autor y título', () => {
    const [group] = groupByCategory([
      book('Zeta', [], { author: 'Borges' }),
      book('Alfa', [], { author: 'Cortázar' }),
      book('Dos', [], { sagaName: 'Saga', sagaOrder: 2 }),
      book('Beta', [], { author: 'Borges' }),
      book('Uno', [], { sagaName: 'Saga', sagaOrder: 1 })
    ]);

    expect(group.books.map((b) => b.title)).toEqual(['Uno', 'Dos', 'Beta', 'Zeta', 'Alfa']);
  });
});

describe('bookSize', () => {
  it('engrosa el lomo con las páginas y respeta el alto de la repisa', () => {
    const thin = bookSize(book('a', [], { pages: 80 }), 0.38, 0.04);
    const thick = bookSize(book('b', [], { pages: 900 }), 0.38, 0.04);

    expect(thick.width).toBeGreaterThan(thin.width);
    expect(thick.height).toBeLessThan(0.34);
  });
});

describe('shelfOrder', () => {
  it('empieza a la altura de la vista, en el primer módulo visible', () => {
    const data = room();
    const shelves = shelfOrder(data).map((index) => data.shelves[index]);

    expect(shelves.slice(0, 3).map(([t0, , z]) => [t0, z])).toEqual([
      [1.0, 1.74],
      [1.0, 1.36],
      [1.0, 0.98]
    ]);
  });

  it('usa el balcón recién cuando se llena todo el piso de abajo', () => {
    const data = room();
    const heights = shelfOrder(data).map((index) => data.shelves[index][2]);
    const lower = BAYS.length * 6;

    expect(heights.slice(0, lower).every((z) => z < 2.5)).toBeTrue();
    expect(heights.slice(lower).every((z) => z > 2.5)).toBeTrue();
    expect(heights.length).toBe(BAYS.length * 7);
  });
});

describe('planShelves', () => {
  const library = () => [
    ...Array.from({ length: 40 }, (_, i) => book(`Novela ${i}`, ['Novela'])),
    book('Ensayo', ['Ensayo']),
    book('Suelto')
  ];

  it('ubica todos los libros dentro de su repisa y sin superponerse', () => {
    const data = room();
    const { books, unplaced } = planShelves(data, library());

    expect(unplaced).toBe(0);
    expect(books.length).toBe(42);
    for (const placed of books) {
      const [t0, t1] = data.shelves[placed.shelf];
      const [from, to] = span(placed);
      expect(from).toBeGreaterThanOrEqual(t0);
      expect(to).toBeLessThanOrEqual(t1);
      const clash = books.filter((other) => {
        const [a, b] = span(other);
        return other !== placed && other.shelf === placed.shelf && from < b && to > a;
      });
      expect(clash).toEqual([]);
    }
  });

  it('saca los libros genéricos que ocupaban el lugar de los propios', () => {
    const data = room();
    const { books, fillers } = planShelves(data, library());

    expect(fillers.length).toBeLessThan(data.books.length);
    for (const placed of books) {
      const [from, to] = span(placed);
      const covered = fillers.filter((filler) => {
        const [a, b] = fillerSpan(filler);
        return filler[0] === placed.shelf && from < b && to > a;
      });
      expect(covered).toEqual([]);
    }
  });

  it('manda arriba solo lo que no entra abajo, sobre el plano de lomos de ese piso', () => {
    const data = room();
    const few = planShelves(data, library());
    const many = planShelves(data, Array.from({ length: 700 }, (_, i) => book(`Libro ${i}`)));
    const upper = many.books.filter((placed) => placed.z > 2.5);

    expect(few.books.every((placed) => placed.z < 2.5 && placed.radius === RADIUS)).toBeTrue();
    expect(upper.length).toBeGreaterThan(0);
    expect(upper.every((placed) => placed.radius === UPPER_RADIUS)).toBeTrue();
    for (const placed of upper) {
      const [t0, t1] = data.shelves[placed.shelf];
      const [from, to] = span(placed);
      expect(from).toBeGreaterThanOrEqual(t0);
      expect(to).toBeLessThanOrEqual(t1);
    }
  });

  it('pone una placa por categoría, en orden', () => {
    const { plates } = planShelves(room(), library());

    expect(plates.map((p) => p.label)).toEqual(['Ensayo', 'Novela', UNCATEGORIZED]);
  });

  it('cuenta los libros que no entran', () => {
    const many = Array.from({ length: 900 }, (_, i) => book(`Libro ${i}`));
    const { books, unplaced } = planShelves(room(), many);

    expect(unplaced).toBeGreaterThan(0);
    expect(books.length + unplaced).toBe(900);
  });

  it('deja la sala intacta si no hay libros', () => {
    const data = room();

    expect(planShelves(data, []).fillers.length).toBe(data.books.length);
  });
});
