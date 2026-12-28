/** Dónde se tocó la página: el borde izquierdo, el centro o el derecho. */
export type TapZone = 'prev' | 'center' | 'next';

const EDGE = 0.28;

/** `x` medido desde el borde izquierdo del visor. */
export function tapZone(x: number, width: number): TapZone {
  if (x < width * EDGE) return 'prev';
  return x > width * (1 - EDGE) ? 'next' : 'center';
}
