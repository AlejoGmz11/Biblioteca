import { buildFillerBooks } from './filler-books';
import { FillerBook, RoomData } from './room-data';

function book(overrides: { flat?: boolean; bands?: number[]; label?: [number, number] | null } = {}): FillerBook {
  const { flat = false, bands = [], label = null } = overrides;
  return [0, 0, 0.5, 0.04, 0.28, 4.3, 0.004, 0, 0, flat ? 1 : 0, label, bands, 1, 1, 1, 1, 1, 1];
}

const data = {
  palette: [
    [0.2, 0.05, 0.02],
    [0.6, 0.55, 0.4]
  ],
  gold: [0.4, 0.3, 0.1],
  books: []
} as unknown as RoomData;

const vertices = (books: FillerBook[]) => buildFillerBooks(data, books).getAttribute('position').count;

describe('buildFillerBooks', () => {
  it('genera un color y una coordenada de textura por vértice', () => {
    const geometry = buildFillerBooks(data, [book()]);
    const count = geometry.getAttribute('position').count;

    expect(count).toBeGreaterThan(0);
    expect(geometry.getAttribute('color').count).toBe(count);
    expect(geometry.getAttribute('uv').count).toBe(count);
  });

  it('agrega geometría por cada banda dorada y por la etiqueta', () => {
    const plain = vertices([book()]);

    expect(vertices([book({ bands: [0.1, 0.004] })])).toBeGreaterThan(plain);
    expect(vertices([book({ label: [1, 0.6] })])).toBeGreaterThan(plain);
  });

  it('no decora los libros acostados', () => {
    const decorated = book({ flat: true, bands: [0.1, 0.004], label: [1, 0.6] });

    expect(vertices([decorated])).toBe(vertices([book({ flat: true })]));
  });

  it('apoya cada libro a la altura de su repisa', () => {
    const geometry = buildFillerBooks(data, [book()]);
    geometry.computeBoundingBox();

    expect(geometry.boundingBox!.min.y).toBeCloseTo(0.5);
    expect(geometry.boundingBox!.max.y).toBeCloseTo(0.78);
  });
});
