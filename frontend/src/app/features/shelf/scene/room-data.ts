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
  room: {
    radius: number;
    spineRadius: number;
    /** El piso alto está más atrás: tiene su propia pared y plano de lomos. */
    upperRadius: number;
    upperSpineRadius: number;
    rowHeight: number;
    plankThickness: number;
    ceiling: number;
  };
  /** Baranda del balcón: radio, altura del piso y del pasamanos. */
  balcony: { radius: number; floor: number; handrail: number };
  /** Escalera corrediza, exportada en el ángulo `theta`. */
  ladder: { theta: number; footRadius: number; railRadius: number; railHeight: number; width: number };
  /** Punto de vista del pasillo de arriba; `turn` se mide desde la tangente. */
  upper: { radius: number; height: number; turn: number; pitch: number };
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
