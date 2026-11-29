/** La escalera corrediza: gira sobre el eje de la sala y arrastra su sombra. */
import { CanvasTexture, Group, Mesh, MeshBasicMaterial, Object3D, PlaneGeometry } from 'three';
import { polar } from './camera-rail';
import { RoomData } from './room-data';

/** Devuelve el grupo que hay que girar para deslizarla. */
export function slidingLadder(model: Object3D, data: RoomData): Group {
  const pivot = new Group();
  pivot.name = 'sliding-ladder';
  pivot.add(model);
  // La sala se hornea sin la escalera: la sombra bajo cada pata va aparte.
  const { theta, footRadius, width } = data.ladder;
  const material = new MeshBasicMaterial({
    map: shadowTexture(),
    transparent: true,
    depthWrite: false,
    toneMapped: false
  });
  for (const side of [-1, 1]) {
    const shadow = new Mesh(new PlaneGeometry(0.22, 0.4), material);
    shadow.position.set(...polar(theta + (side * width) / 2 / footRadius, footRadius + 0.03, 0.004));
    shadow.rotation.set(-Math.PI / 2, 0, -theta);
    // Solo las patas de madera y bronce se pueden agarrar.
    shadow.raycast = () => undefined;
    pivot.add(shadow);
  }
  return pivot;
}

/** Ángulo de giro del grupo para que la escalera quede en `theta`. */
export function ladderRotation(data: RoomData, theta: number): number {
  return data.ladder.theta - theta;
}

function shadowTexture(): CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const context = canvas.getContext('2d')!;
  const gradient = context.createRadialGradient(32, 32, 0, 32, 32, 32);
  gradient.addColorStop(0, 'rgba(0,0,0,0.75)');
  gradient.addColorStop(1, 'rgba(0,0,0,0)');
  context.fillStyle = gradient;
  context.fillRect(0, 0, 64, 64);
  return new CanvasTexture(canvas);
}
