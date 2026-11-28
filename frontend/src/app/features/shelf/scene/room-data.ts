/** Formato de `books.json`, que genera `tools/blender/export_room.py`. */

export type Rgb = [number, number, number];

/**
 * [repisa, θ, altura, ancho, alto, radio, panza, color, inclinación, acostado,
 *  etiqueta, bandas, luz abajo (r, g, b), luz arriba (r, g, b)]
 */
export type FillerBook = [
  number, number, number, number, number, number, number, number, number, number,
  [number, number] | null,
  number[],
  number, number, number, number, number, number
];

export interface RoomData {
  version: number;
  exposure: number;
  room: { radius: number; spineRadius: number; rowHeight: number; plankThickness: number; ceiling: number };
  camera: {
    radius: number;
    theta: number;
    height: number;
    yaw: number;
    pitch: number;
    lens: number;
    sensorWidth: number;
    aspect: number;
  };
  window: { theta: number; radius: number; sill: number; spring: number };
  /** Colores lineales; el último es el papel de las etiquetas. */
  palette: Rgb[];
  gold: Rgb;
  shelves: [number, number, number][];
  books: FillerBook[];
}
