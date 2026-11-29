import {
  AdditiveBlending,
  BufferGeometry,
  CanvasTexture,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  Mesh,
  MeshBasicMaterial,
  Points,
  PointsMaterial,
  RepeatWrapping,
  Sprite,
  SpriteMaterial,
  SRGBColorSpace,
  Vector3
} from 'three';
import { polar } from './camera-rail';
import { RoomData } from './room-data';

/** Haces de luz desde la ventana y polvo en suspensión (no se pueden hornear). */
export class Atmosphere {
  readonly group = new Group();
  private readonly dust: Points;
  private readonly home: Float32Array;
  private readonly beams: { material: MeshBasicMaterial; opacity: number; center: Vector3; normal: Vector3 }[] = [];

  constructor(data: RoomData) {
    const { theta, radius, sill, spring } = data.window;
    const center = new Vector3(...polar(theta, data.room.upperRadius - 0.45, spring + 0.1));
    // Mismo punto del piso al que apunta el sol en Blender: (x 1.5, y 0.9) → z -0.9.
    const target = new Vector3(1.3, 0, -0.9);
    const across = new Vector3(Math.cos(theta), 0, Math.sin(theta));

    const gradient = beamTexture();
    const beams = [
      { from: -0.8, to: -0.3, rise: 0.5, opacity: 0.34 },
      { from: -0.2, to: 0.14, rise: 0.2, opacity: 0.44 },
      { from: 0.24, to: 0.78, rise: -0.25, opacity: 0.3 },
      { from: -0.9, to: 0.9, rise: (sill - spring) * 0.7, opacity: 0.2 }
    ];
    // Resplandor alrededor de la ventana, en lugar de la niebla del render.
    const glow = new Sprite(
      new SpriteMaterial({
        map: dotTexture(),
        color: 0xffddb0,
        transparent: true,
        opacity: 0.32,
        blending: AdditiveBlending,
        depthWrite: false,
        depthTest: false,
        toneMapped: false
      })
    );
    glow.position.copy(center);
    glow.scale.set(5.2, 5.2, 1);
    this.group.add(glow);
    for (const beam of beams) {
      const a = center.clone().addScaledVector(across, beam.from * radius).setY(center.y + beam.rise);
      const b = center.clone().addScaledVector(across, beam.to * radius).setY(center.y + beam.rise);
      const c = target.clone().addScaledVector(across, beam.to * radius * 2.2);
      const d = target.clone().addScaledVector(across, beam.from * radius * 2.2);
      const geometry = new BufferGeometry();
      geometry.setAttribute(
        'position',
        new Float32BufferAttribute([a, b, c, a, c, d].flatMap((p) => p.toArray()), 3)
      );
      geometry.setAttribute('uv', new Float32BufferAttribute([0, 1, 1, 1, 1, 0, 0, 1, 1, 0, 0, 0], 2));
      const material = new MeshBasicMaterial({
        map: gradient,
        color: 0xffe3b0,
        transparent: true,
        opacity: beam.opacity,
        blending: AdditiveBlending,
        depthWrite: false,
        side: DoubleSide,
        toneMapped: false
      });
      this.group.add(new Mesh(geometry, material));
      this.beams.push({
        material,
        opacity: beam.opacity,
        center: a.clone().add(b).add(c).add(d).multiplyScalar(0.25),
        normal: b.clone().sub(a).cross(d.clone().sub(a)).normalize()
      });
    }

    const count = 700;
    this.home = new Float32Array(count * 3);
    const random = seeded(11);
    const point = new Vector3();
    for (let i = 0; i < count; i++) {
      point.copy(center).lerp(target, random());
      point.x += (random() - 0.5) * 1.8;
      point.y += (random() - 0.5) * 1.4;
      point.z += (random() - 0.5) * 1.8;
      point.toArray(this.home, i * 3);
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new Float32BufferAttribute(this.home.slice(), 3));
    this.dust = new Points(
      geometry,
      new PointsMaterial({
        map: dotTexture(),
        color: 0xffe6bd,
        size: 0.012,
        transparent: true,
        opacity: 0.55,
        blending: AdditiveBlending,
        depthWrite: false,
        toneMapped: false
      })
    );
    this.group.add(this.dust);
  }

  /** Apaga los haces vistos de canto, que se notarían como rayas finas. */
  face(viewer: Vector3): void {
    const toViewer = new Vector3();
    for (const { material, opacity, center, normal } of this.beams) {
      const facing = Math.abs(toViewer.copy(viewer).sub(center).normalize().dot(normal));
      material.opacity = opacity * Math.min(1, facing / 0.35) ** 2;
    }
  }

  /** Mueve el polvo; `seconds` es el tiempo transcurrido desde el inicio. */
  update(seconds: number): void {
    const attribute = this.dust.geometry.getAttribute('position');
    for (let i = 0; i < attribute.count; i++) {
      const phase = i * 2.399;
      attribute.setXYZ(
        i,
        this.home[i * 3] + Math.sin(seconds * 0.11 + phase) * 0.09,
        this.home[i * 3 + 1] + Math.sin(seconds * 0.07 + phase * 1.7) * 0.12,
        this.home[i * 3 + 2] + Math.cos(seconds * 0.09 + phase) * 0.09
      );
    }
    attribute.needsUpdate = true;
  }
}

function seeded(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296;
  };
}

function canvas(width: number, height: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const element = document.createElement('canvas');
  element.width = width;
  element.height = height;
  return [element, element.getContext('2d')!];
}

/** Haz con bordes suaves que se desvanece hacia el piso. */
function beamTexture(): CanvasTexture {
  const [element, context] = canvas(128, 256);
  const image = context.createImageData(128, 256);
  for (let y = 0; y < 256; y++) {
    const along = 1 - y / 255; // 1 junto a la ventana
    for (let x = 0; x < 128; x++) {
      const edge = Math.sin((Math.PI * x) / 127) ** 2;
      const value = 255 * edge * Math.min(1, along * 1.4) ** 1.3 * Math.min(1, (1 - along) * 8);
      image.data.set([value, value, value, 255], (y * 128 + x) * 4);
    }
  }
  context.putImageData(image, 0, 0);
  const texture = new CanvasTexture(element);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

function dotTexture(): CanvasTexture {
  const [element, context] = canvas(32, 32);
  const gradient = context.createRadialGradient(16, 16, 0, 16, 16, 16);
  gradient.addColorStop(0, 'rgba(255,255,255,1)');
  gradient.addColorStop(1, 'rgba(255,255,255,0)');
  context.fillStyle = gradient;
  context.fillRect(0, 0, 32, 32);
  return new CanvasTexture(element);
}

/** Textura de cuero gastado en grises que multiplica el color de los libros. */
export function wearTexture(): CanvasTexture {
  const size = 512;
  const [element, context] = canvas(size, size);
  const random = seeded(5);
  context.fillStyle = 'rgb(232,232,232)';
  context.fillRect(0, 0, size, size);
  // Manchas grandes, grano fino y rayones.
  const blots: [number, number, number, number][] = [
    [140, 10, 46, 0.1],
    [1600, 2, 9, 0.09],
    [9000, 0.4, 1.6, 0.13]
  ];
  for (const [count, min, max, alpha] of blots) {
    for (let i = 0; i < count; i++) {
      const tone = random() < 0.55 ? 0 : 255;
      context.fillStyle = `rgba(${tone},${tone},${tone},${alpha * random()})`;
      context.beginPath();
      context.arc(random() * size, random() * size, min + random() * (max - min), 0, Math.PI * 2);
      context.fill();
    }
  }
  for (let i = 0; i < 220; i++) {
    context.strokeStyle = `rgba(255,255,255,${random() * 0.22})`;
    context.beginPath();
    const x = random() * size;
    const y = random() * size;
    context.moveTo(x, y);
    context.lineTo(x + (random() - 0.5) * 18, y + (random() - 0.5) * 40);
    context.stroke();
  }
  const texture = new CanvasTexture(element);
  texture.colorSpace = SRGBColorSpace;
  texture.wrapS = RepeatWrapping;
  texture.wrapT = RepeatWrapping;
  return texture;
}
