/**
 * Los dos pisos de la sala: hasta dónde se desliza la escalera, la vista del
 * pasillo de arriba y el recorrido de la cámara para subir y bajar.
 */
import { CameraPose, RAIL_MAX, clampRail, polar } from './camera-rail';
import { RoomData } from './room-data';

/** `moving` es el tiempo que la cámara está en la escalera. */
export type Level = 'lower' | 'upper' | 'moving';

/** Tramo del riel que recorre la escalera (θ). */
export const LADDER_MIN = -0.9;
export const LADDER_MAX = 2.25;
/** Radianes que la escalera se mantiene por delante de la cámara de abajo. */
export const LADDER_AHEAD = 0.35;
/** Tramo del pasillo de arriba que se puede caminar (θ). */
export const UPPER_MIN = 0.45;
export const UPPER_MAX = 2.45;
/** Cuánto se puede mirar hacia abajo y hacia arriba desde el pasillo, en radianes. */
export const TILT_MIN = -0.45;
export const TILT_MAX = 0.3;
/** Máximo que avanza la escalera con un solo movimiento del puntero. */
const SLIDE_STEP = 0.25;
/** Separación entre el lugar de la escalera y el punto al que se llega arriba o abajo. */
const STEP_OFF_UPPER = 0.3;
const STEP_OFF_LOWER = 0.65;

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

export const clampUpper = (theta: number) => clamp(theta, UPPER_MIN, UPPER_MAX);
export const clampTilt = (tilt: number) => clamp(tilt, TILT_MIN, TILT_MAX);

/** La escalera nunca queda sobre la cámara de abajo: si esta avanza, la empuja. */
export function clampLadder(theta: number, cameraTheta: number): number {
  return clamp(Math.min(theta, cameraTheta - LADDER_AHEAD), LADDER_MIN, LADDER_MAX);
}

/**
 * Radianes que hay que correr la escalera para que siga al puntero. `perRadian`
 * es lo que se mueve en pantalla, en píxeles, el punto agarrado por cada radián.
 */
export function slideAmount(dx: number, dy: number, [vx, vy]: [number, number]): number {
  const length = vx * vx + vy * vy;
  return length < 1 ? 0 : clamp((dx * vx + dy * vy) / length, -SLIDE_STEP, SLIDE_STEP);
}

export function upperPose(data: RoomData, theta: number, tilt: number): CameraPose {
  const { radius, height, turn, pitch } = data.upper;
  const [x, y, z] = polar(theta, radius, height);
  return { x, y, z, yaw: Math.PI / 2 - theta + turn, pitch: pitch + tilt };
}

/** Lugar del pasillo al que se llega subiendo por la escalera. */
export function arrival(ladderTheta: number): number {
  return clampUpper(ladderTheta + STEP_OFF_UPPER);
}

/** Desde un lugar del pasillo: dónde va la escalera y a qué punto del riel se baja. */
export function landing(data: RoomData, upperTheta: number): { ladder: number; rail: number } {
  const ladder = clampLadder(upperTheta - STEP_OFF_UPPER, data.camera.theta + RAIL_MAX);
  return { ladder, rail: clampRail(ladder + STEP_OFF_LOWER - data.camera.theta) };
}

/** Momentos del recorrido: abajo, frente a la escalera, sobre la baranda y arriba. */
const TIMES = [0, 0.32, 0.76, 1];

/**
 * Cámara a mitad de camino entre `lower` (progreso 0) y `upper` (progreso 1):
 * se acerca a la escalera, trepa mirando hacia arriba y pasa sobre la baranda.
 */
export function climbPose(
  data: RoomData,
  lower: CameraPose,
  upper: CameraPose,
  ladderTheta: number,
  progress: number
): CameraPose {
  const { ladder, balcony } = data;
  // Cada punto: [θ, radio, altura, giro, inclinación].
  const around = (pose: CameraPose) => [
    Math.atan2(pose.x, -pose.z),
    Math.hypot(pose.x, pose.z),
    pose.y,
    pose.yaw,
    pose.pitch
  ];
  const facingWall = -ladderTheta;
  const points = [
    around(lower),
    [ladderTheta, ladder.footRadius - 0.55, lower.y + 0.05, facingWall, 0.42],
    [ladderTheta, balcony.radius - 0.45, balcony.handrail + 0.42, facingWall + 0.5, -0.1],
    around(upper)
  ];
  // Cada giro toma el camino corto respecto del anterior.
  for (let i = 1; i < points.length; i++) {
    const turn = points[i][3] - points[i - 1][3];
    points[i][3] -= Math.round(turn / (Math.PI * 2)) * Math.PI * 2;
  }
  const t = clamp(progress, 0, 1);
  const [theta, radius, height, yaw, pitch] = points[0].map((_, channel) =>
    smooth(
      TIMES,
      points.map((point) => point[channel]),
      t
    )
  );
  const [x, y, z] = polar(theta, radius, height);
  return { x, y, z, yaw, pitch };
}

/**
 * Curva suave por los puntos, sin pasarse entre uno y otro (Hermite monótona).
 * Arranca y termina frenada.
 */
function smooth(times: number[], values: number[], t: number): number {
  const slope = (i: number) => {
    if (i === 0 || i === times.length - 1) {
      return 0;
    }
    const before = (values[i] - values[i - 1]) / (times[i] - times[i - 1]);
    const after = (values[i + 1] - values[i]) / (times[i + 1] - times[i]);
    return before * after <= 0 ? 0 : 2 / (1 / before + 1 / after);
  };
  let i = 0;
  while (i < times.length - 2 && t > times[i + 1]) {
    i++;
  }
  const span = times[i + 1] - times[i];
  const k = (t - times[i]) / span;
  const k2 = k * k;
  const k3 = k2 * k;
  return (
    values[i] * (2 * k3 - 3 * k2 + 1) +
    slope(i) * span * (k3 - 2 * k2 + k) +
    values[i + 1] * (-2 * k3 + 3 * k2) +
    slope(i + 1) * span * (k3 - k2)
  );
}
