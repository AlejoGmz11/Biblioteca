/** Mallas de los libros propios (una por libro) y de las placas de categoría. */
import { DoubleSide, Group, Mesh, MeshBasicMaterial } from 'three';
import { PlacedBook, Plate, ShelfPlan } from '../layout/shelf-layout';
import { BACK_DEPTH, BookSpot, QuadBuffer, SEGMENTS, lightAtHeight, placer, spineProfile } from './book-geometry';
import { polar } from './camera-rail';
import { Rgb } from './room-data';
import { leatherColor, plateTexture, spineTexture } from './spine-texture';

/** Los libros propios se ven algo más iluminados que los genéricos. */
const GAIN = 1.35;
const MIN_LIGHT = 0.32;
const PLATE_HEIGHT = 0.048;

export function buildLibrary(plan: ShelfPlan, anisotropy: number): Group {
  const group = new Group();
  for (const book of plan.books) {
    group.add(realBook(book, anisotropy));
  }
  for (const plate of plan.plates) {
    group.add(categoryPlate(plate, anisotropy));
  }
  return group;
}

/** Sube la luz para que el título se lea también en los rincones oscuros. */
function readable(light: Rgb): Rgb {
  const luminance = 0.2126 * light[0] + 0.7152 * light[1] + 0.0722 * light[2];
  const factor = Math.min(4, Math.max(GAIN, MIN_LIGHT / Math.max(luminance, 0.01)));
  return [light[0] * factor, light[1] * factor, light[2] * factor];
}

function realBook(placed: PlacedBook, anisotropy: number): Mesh {
  const spot: BookSpot = {
    theta: placed.theta,
    z: placed.z,
    width: placed.width,
    height: placed.height,
    // Apenas adelantado respecto de los genéricos.
    radius: placed.radius - 0.008,
    bulge: placed.width * 0.1
  };
  const place = placer(spot);
  const low = readable(placed.lightLow);
  const high = readable(placed.lightHigh);
  const lit = (h: number, factor: number): Rgb => {
    const light = lightAtHeight(low, high, h, spot.height);
    return [light[0] * factor, light[1] * factor, light[2] * factor];
  };

  const buffer = new QuadBuffer();
  const profile = spineProfile(spot);
  const levels = [0, 0.2, 0.8, 1].map((k) => k * spot.height);
  for (let k = 0; k < SEGMENTS; k++) {
    const a = profile[k];
    const b = profile[k + 1];
    for (let j = 0; j < levels.length - 1; j++) {
      const [h0, h1] = [levels[j], levels[j + 1]];
      buffer.quad(
        [place(a.u, a.v, h0), place(b.u, b.v, h0), place(b.u, b.v, h1), place(a.u, a.v, h1)],
        [lit(h0, a.shade), lit(h0, b.shade), lit(h1, b.shade), lit(h1, a.shade)],
        [
          [a.t, h0 / spot.height],
          [b.t, h0 / spot.height],
          [b.t, h1 / spot.height],
          [a.t, h1 / spot.height]
        ]
      );
    }
  }
  // Costados y tapa: toman un punto liso del cuero, junto al borde del lomo.
  const plain: [number, number][] = Array(4).fill([0.02, 0.5]);
  for (const edge of [profile[0], profile[SEGMENTS]]) {
    buffer.quad(
      [place(edge.u, edge.v, 0), place(edge.u, BACK_DEPTH, 0), place(edge.u, BACK_DEPTH, spot.height), place(edge.u, edge.v, spot.height)],
      [lit(0, 0.45), lit(0, 0.45), lit(spot.height, 0.45), lit(spot.height, 0.45)],
      plain
    );
  }
  for (let k = 0; k < SEGMENTS; k++) {
    const a = profile[k];
    const b = profile[k + 1];
    const top = lit(spot.height, 0.75);
    buffer.quad(
      [place(a.u, a.v, spot.height), place(b.u, b.v, spot.height), place(b.u, BACK_DEPTH, spot.height), place(a.u, BACK_DEPTH, spot.height)],
      [top, top, top, top],
      plain
    );
  }

  // Hasta que llegue la portada, el lomo usa el color de su categoría.
  const leather = leatherColor(placed.color, placed.category, placed.book.id);
  const texture = spineTexture(placed.book, leather, spot.width / spot.height, anisotropy);
  const mesh = new Mesh(buffer.build(), new MeshBasicMaterial({ map: texture, vertexColors: true, side: DoubleSide }));
  mesh.name = `book-${placed.book.id}`;
  mesh.userData = { bookId: placed.book.id };
  return mesh;
}

/** Repinta el lomo del estante con otro color de fondo. */
export function paintSpine(mesh: Mesh, { book, width, height }: PlacedBook, color: Rgb, anisotropy: number): void {
  const material = mesh.material as MeshBasicMaterial;
  material.map?.dispose();
  material.map = spineTexture(book, color, width / height, anisotropy);
}

function categoryPlate(plate: Plate, anisotropy: number): Mesh {
  // Justo delante de la moldura de la repisa, que sobresale 8 mm del borde.
  const radius = plate.radius - 0.057;
  const buffer = new QuadBuffer();
  const segments = 8;
  const luminance = 0.2126 * plate.light[0] + 0.7152 * plate.light[1] + 0.0722 * plate.light[2];
  const shine = Math.min(0.8, 0.3 + luminance);
  const color: Rgb = [shine, shine * 0.95, shine * 0.86];
  const from = plate.theta - plate.width / 2 / radius;
  const step = plate.width / radius / segments;
  const top = plate.z - 0.001;
  const bottom = top - PLATE_HEIGHT;
  for (let i = 0; i < segments; i++) {
    const a = from + step * i;
    const b = a + step;
    buffer.quad(
      [polar(a, radius, bottom), polar(b, radius, bottom), polar(b, radius, top), polar(a, radius, top)],
      [color, color, color, color],
      [
        [i / segments, 0],
        [(i + 1) / segments, 0],
        [(i + 1) / segments, 1],
        [i / segments, 1]
      ]
    );
  }
  const texture = plateTexture(plate.label, plate.width / PLATE_HEIGHT, anisotropy);
  const mesh = new Mesh(
    buffer.build(),
    new MeshBasicMaterial({ map: texture, vertexColors: true, side: DoubleSide, toneMapped: false })
  );
  mesh.name = `plate-${plate.label}`;
  return mesh;
}
