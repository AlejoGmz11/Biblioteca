import { CameraPose, RAIL_MAX, RAIL_MIN, railPose } from './camera-rail';
import {
  LADDER_AHEAD,
  LADDER_MIN,
  UPPER_MAX,
  UPPER_MIN,
  arrival,
  clampLadder,
  climbPose,
  landing,
  slideAmount,
  upperPose
} from './levels';
import { RoomData } from './room-data';

/** Las medidas de la sala que exporta Blender. */
const data = {
  camera: { radius: 3.38, theta: 1.606, height: 1.5, yaw: 0.47, pitch: 0.06, lens: 17, sensorWidth: 36, aspect: 1.83 },
  balcony: { radius: 3.88, floor: 2.83, handrail: 3.745 },
  ladder: { theta: 0.62, footRadius: 2.97, railRadius: 3.79, railHeight: 2.81, width: 0.5 },
  upper: { radius: 4.12, height: 4.28, turn: -0.16, pitch: -0.16 }
} as unknown as RoomData;

const radius = (pose: CameraPose) => Math.hypot(pose.x, pose.z);
const theta = (pose: CameraPose) => Math.atan2(pose.x, -pose.z);
/** Radio de la escalera a una altura dada. */
const ladderRadius = (height: number) =>
  data.ladder.footRadius + (height / data.ladder.railHeight) * (data.ladder.railRadius - data.ladder.footRadius);

describe('escalera corrediza', () => {
  it('se mantiene por delante de la cámara y dentro del riel', () => {
    expect(clampLadder(0.6, 1.6)).toBe(0.6);
    expect(clampLadder(2, 1.6)).toBeCloseTo(1.6 - LADDER_AHEAD);
    expect(clampLadder(-9, 1.6)).toBe(LADDER_MIN);
  });

  it('sigue al puntero según cómo se ve el riel en pantalla', () => {
    expect(slideAmount(30, 0, [600, 0])).toBeCloseTo(0.05);
    // Un arrastre perpendicular al riel no la mueve.
    expect(slideAmount(0, 30, [600, 0])).toBeCloseTo(0);
    expect(slideAmount(9000, 0, [600, 0])).toBe(0.25);
    expect(slideAmount(30, 30, [0, 0])).toBe(0);
  });
});

describe('subir y bajar', () => {
  const ladderAt = [-0.4, 0.62, 1.2];
  const rails = [RAIL_MIN, 0, RAIL_MAX];

  it('empieza abajo y termina en el pasillo', () => {
    const lower = railPose(data.camera, 0);
    const upper = upperPose(data, arrival(0.62), 0);
    const start = climbPose(data, lower, upper, 0.62, 0);
    const end = climbPose(data, lower, upper, 0.62, 1);

    for (const key of ['x', 'y', 'z', 'yaw', 'pitch'] as const) {
      expect(start[key]).toBeCloseTo(lower[key]);
      expect(end[key]).toBeCloseTo(upper[key]);
    }
  });

  it('no atraviesa la baranda ni la escalera', () => {
    for (const rail of rails) {
      for (const wanted of ladderAt) {
        const ladder = clampLadder(wanted, data.camera.theta + rail);
        const lower = railPose(data.camera, rail);
        const upper = upperPose(data, arrival(ladder), 0);
        for (let step = 0; step <= 200; step++) {
          const pose = climbPose(data, lower, upper, ladder, step / 200);
          const where = `riel ${rail}, escalera ${ladder.toFixed(2)}, paso ${step}`;
          if (Math.abs(radius(pose) - data.balcony.radius) < 0.12) {
            expect(pose.y).withContext(where).toBeGreaterThan(data.balcony.handrail + 0.2);
          }
          const beside = Math.abs(theta(pose) - ladder) * radius(pose) < data.ladder.width / 2 + 0.1;
          if (beside && pose.y < data.ladder.railHeight + 0.6) {
            expect(ladderRadius(pose.y) - radius(pose)).withContext(where).toBeGreaterThan(0.2);
          }
        }
      }
    }
  });

  it('baja delante de la escalera, dentro del recorrido de la cámara', () => {
    for (const from of [UPPER_MIN, 1.4, UPPER_MAX]) {
      const { ladder, rail } = landing(data, from);

      expect(rail).toBeGreaterThanOrEqual(RAIL_MIN);
      expect(rail).toBeLessThanOrEqual(RAIL_MAX);
      expect(ladder).toBeLessThanOrEqual(data.camera.theta + rail - LADDER_AHEAD + 1e-9);
    }
  });
});
