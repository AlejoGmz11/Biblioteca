import { RoomData } from './room-data';

/** Cuánto se puede deslizar la cámara por el riel, en radianes desde el punto inicial. */
/** Más a la izquierda la cámara se mete en la escalera. */
export const RAIL_MIN = -0.9;
export const RAIL_MAX = 1.0;

export interface CameraPose {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
}

/**
 * Convierte coordenadas de la sala (θ, radio, altura) a las de three.js.
 * θ = 0 apunta hacia -Z y crece hacia +X.
 */
export function polar(theta: number, radius: number, height: number): [number, number, number] {
  return [radius * Math.sin(theta), height, -radius * Math.cos(theta)];
}

export function clampRail(offset: number): number {
  return Math.min(RAIL_MAX, Math.max(RAIL_MIN, offset));
}

/** Posición de la cámara tras avanzar `offset` radianes por el riel circular. */
export function railPose(camera: RoomData['camera'], offset: number): CameraPose {
  const rail = clampRail(offset);
  const [x, y, z] = polar(camera.theta + rail, camera.radius, camera.height);
  return { x, y, z, yaw: camera.yaw - rail, pitch: camera.pitch };
}

/**
 * Campo de visión vertical (grados) que mantiene el encuadre de referencia:
 * en pantallas más anchas conserva el ancho; en más angostas, el alto.
 */
export function verticalFov(camera: RoomData['camera'], aspect: number): number {
  const horizontal = camera.sensorWidth / 2 / camera.lens;
  const tangent = horizontal / Math.max(aspect, camera.aspect);
  return (2 * Math.atan(tangent) * 180) / Math.PI;
}
