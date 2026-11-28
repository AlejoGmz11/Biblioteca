import { RAIL_MAX, RAIL_MIN, clampRail, polar, railPose, verticalFov } from './camera-rail';
import { RoomData } from './room-data';

const camera: RoomData['camera'] = {
  radius: 3,
  theta: Math.PI / 2,
  height: 1.5,
  yaw: 0.4,
  pitch: 0.06,
  lens: 18,
  sensorWidth: 36,
  aspect: 2
};

describe('camera-rail', () => {
  it('convierte θ = 0 en -Z y θ = 90° en +X', () => {
    expect(polar(0, 2, 1)[0]).toBeCloseTo(0);
    expect(polar(0, 2, 1)[2]).toBeCloseTo(-2);
    expect(polar(Math.PI / 2, 2, 1)[0]).toBeCloseTo(2);
    expect(polar(Math.PI / 2, 2, 1)[1]).toBe(1);
  });

  it('limita el recorrido a los extremos del riel', () => {
    expect(clampRail(99)).toBe(RAIL_MAX);
    expect(clampRail(-99)).toBe(RAIL_MIN);
    expect(clampRail(0.2)).toBe(0.2);
  });

  it('gira la cámara junto con su posición, manteniendo radio y altura', () => {
    const pose = railPose(camera, 0.5);

    expect(Math.hypot(pose.x, pose.z)).toBeCloseTo(camera.radius);
    expect(pose.y).toBe(camera.height);
    expect(pose.yaw).toBeCloseTo(camera.yaw - 0.5);
    expect(pose.pitch).toBe(camera.pitch);
  });

  it('conserva el ancho en pantallas anchas y el alto en las angostas', () => {
    const reference = verticalFov(camera, camera.aspect);

    expect(verticalFov(camera, 1)).toBeCloseTo(reference);
    expect(verticalFov(camera, 3)).toBeLessThan(reference);
  });
});
