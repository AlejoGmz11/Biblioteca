/** Geometría común de los libros, con el mismo contorno que en Blender. */
import { BufferGeometry, Float32BufferAttribute } from 'three';
import { polar } from './camera-rail';
import { Rgb } from './room-data';

export type Point = [number, number, number];

export const SEGMENTS = 5;
export const BACK_DEPTH = 0.22;

export interface BookSpot {
  theta: number;
  z: number;
  width: number;
  height: number;
  radius: number;
  bulge: number;
  lean?: number;
}

export interface ProfilePoint {
  /** Metros desde el centro del lomo, a lo ancho. */
  u: number;
  /** Metros hacia la pared (negativo: sobresale hacia la sala). */
  v: number;
  /** Luz relativa: los bordes del lomo curvo reciben menos que el centro. */
  shade: number;
  /** Posición de 0 a 1 a lo ancho del lomo. */
  t: number;
}

/** Acumula triángulos con color por vértice y coordenadas de textura. */
export class QuadBuffer {
  private readonly positions: number[] = [];
  private readonly colors: number[] = [];
  private readonly uvs: number[] = [];

  /** Cuadrilátero a-b-c-d; cada vértice lleva su color y su uv. */
  quad(points: Point[], colors: Rgb[], uvs: [number, number][]): void {
    for (const i of [0, 1, 2, 0, 2, 3]) {
      this.positions.push(...points[i]);
      this.colors.push(...colors[i]);
      this.uvs.push(...uvs[i]);
    }
  }

  build(): BufferGeometry {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new Float32BufferAttribute(this.positions, 3));
    geometry.setAttribute('color', new Float32BufferAttribute(this.colors, 3));
    geometry.setAttribute('uv', new Float32BufferAttribute(this.uvs, 2));
    geometry.computeBoundingSphere();
    return geometry;
  }
}

export function tint(color: Rgb, light: Rgb, factor: number): Rgb {
  return [color[0] * light[0] * factor, color[1] * light[1] * factor, color[2] * light[2] * factor];
}

export function mix(a: Rgb, b: Rgb, k: number): Rgb {
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
}

/** La luz se midió al 20 % y al 80 % del alto: se interpola entre esos puntos. */
export function lightAtHeight(low: Rgb, high: Rgb, h: number, height: number): Rgb {
  return mix(low, high, Math.min(1.2, Math.max(-0.2, (h / height - 0.2) / 0.6)));
}

export function spineProfile(spot: BookSpot, widthScale = 1, offset = 0): ProfilePoint[] {
  return Array.from({ length: SEGMENTS + 1 }, (_, k) => {
    const t = k / SEGMENTS;
    return {
      u: (t - 0.5) * spot.width * widthScale,
      v: -spot.bulge * Math.sin(Math.PI * t) - offset,
      shade: 0.62 + 0.48 * Math.sin(Math.PI * (0.12 + 0.76 * t)),
      t
    };
  });
}

/** Punto a `u` metros del centro del lomo, `v` hacia la pared y `h` sobre la base. */
export function placer(spot: BookSpot): (u: number, v: number, h: number) => Point {
  const { theta, z, width, radius, lean = 0 } = spot;
  const [cx, , cz] = polar(theta, radius, 0);
  const tangent = [Math.cos(theta), Math.sin(theta)];
  const radial = [Math.sin(theta), -Math.cos(theta)];
  return (u, v, h) => {
    let across = u;
    let up = h;
    if (lean) {
      const fromPivot = u + width / 2;
      across = fromPivot * Math.cos(lean) + h * Math.sin(lean) - width / 2;
      up = -fromPivot * Math.sin(lean) + h * Math.cos(lean);
    }
    return [cx + tangent[0] * across + radial[0] * v, z + up, cz + tangent[1] * across + radial[1] * v];
  };
}
