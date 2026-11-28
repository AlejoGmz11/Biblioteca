/** Cálculos de la vista de inspección, sin dependencias de three.js. */

export const MIN_ZOOM = 0.62;
export const MAX_ZOOM = 1.5;
export const MAX_PITCH = 1.3;

/** Espacio de la pantalla, en píxeles, que ocupa el panel de datos. */
export interface Insets {
  left: number;
  bottom: number;
}

export interface Framing {
  /** Distancia de la cámara al libro, en metros. */
  distance: number;
  /** Desplazamiento desde el centro de la vista, en metros (derecha y arriba). */
  right: number;
  up: number;
}

export function easeInOut(t: number): number {
  const k = Math.min(1, Math.max(0, t));
  return k < 0.5 ? 4 * k * k * k : 1 - (-2 * k + 2) ** 3 / 2;
}

export const clampZoom = (zoom: number) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));
export const clampPitch = (pitch: number) => Math.min(MAX_PITCH, Math.max(-MAX_PITCH, pitch));

/** Punto de una curva cuadrática de `a` a `c` que pasa cerca de `b`. */
export function bezier(a: number, b: number, c: number, t: number): number {
  return (1 - t) ** 2 * a + 2 * (1 - t) * t * b + t ** 2 * c;
}

/**
 * Dónde poner el libro para que entre completo en la parte de la pantalla que deja
 * libre el panel. `fov` es el campo de visión vertical en grados.
 */
export function frameBook(
  size: { width: number; height: number },
  viewport: { width: number; height: number },
  fov: number,
  insets: Insets
): Framing {
  const freeWidth = Math.max(1, viewport.width - insets.left);
  const freeHeight = Math.max(1, viewport.height - insets.bottom);
  const tangent = Math.tan((fov * Math.PI) / 360);
  // Metros visibles por cada metro de distancia y por píxel.
  const perPixel = (2 * tangent) / viewport.height;
  const forHeight = size.height / (perPixel * freeHeight * 0.64);
  const forWidth = size.width / (perPixel * freeWidth * 0.72);
  const distance = Math.max(forHeight, forWidth);
  return {
    distance,
    right: (insets.left / 2) * perPixel * distance,
    up: (insets.bottom / 2) * perPixel * distance
  };
}
