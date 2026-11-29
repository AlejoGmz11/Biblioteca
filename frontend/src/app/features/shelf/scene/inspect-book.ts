/**
 * El libro cerrado que se ve en el centro: dos tapas, lomo curvo y el bloque de
 * hojas. El lomo mira hacia -X, la portada hacia +Z y el origen está en el centro.
 */
import {
  BoxGeometry,
  BufferGeometry,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  Mesh,
  MeshStandardMaterial,
  SRGBColorSpace,
  Texture
} from 'three';
import { pagesTexture } from './cover-texture';
import { Rgb } from './room-data';

const BOARD = 0.0035;
const OVERHANG = 0.0045;
const SEGMENTS = 10;

export interface BookDimensions {
  /** Ancho de tapa. */
  width: number;
  height: number;
  thickness: number;
}

export class InspectBook {
  readonly group = new Group();
  private readonly front: MeshStandardMaterial;
  private readonly back: MeshStandardMaterial;
  private readonly spine: MeshStandardMaterial;
  /** Cantos de las tapas, del color liso de la encuadernación. */
  private readonly edge = paint({});

  constructor(size: BookDimensions, leather: Rgb, textures: { spine: Texture; front: Texture; back: Texture }) {
    const { width, height, thickness } = size;
    const edge = this.edge;
    this.setColor(leather);
    this.front = paint({ map: textures.front }, 0.45);
    this.back = paint({ map: textures.back });
    this.spine = paint({ map: textures.spine, side: DoubleSide });

    // Caras de BoxGeometry: +X, -X, +Y, -Y, +Z, -Z.
    const board = (z: number, materials: MeshStandardMaterial[]) => {
      const mesh = new Mesh(new BoxGeometry(width, height, BOARD), materials);
      mesh.position.z = z;
      this.group.add(mesh);
    };
    board(thickness / 2 - BOARD / 2, [edge, edge, edge, edge, this.front, edge]);
    board(-thickness / 2 + BOARD / 2, [edge, edge, edge, edge, edge, this.back]);

    const fore = paint({ map: pagesTexture(true) }, 0.9);
    const head = paint({ map: pagesTexture(false) }, 0.9);
    const pages = new Mesh(
      new BoxGeometry(width - OVERHANG, height - OVERHANG * 2, thickness - BOARD * 2),
      [fore, edge, head, head, edge, edge]
    );
    pages.position.x = -OVERHANG / 2;
    this.group.add(pages);

    this.group.add(new Mesh(spineGeometry(size), this.spine));
  }

  setColor([r, g, b]: Rgb): void {
    this.edge.color.setRGB(r / 255, g / 255, b / 255, SRGBColorSpace);
  }

  setSpine(texture: Texture): void {
    replace(this.spine, texture);
  }

  setFront(texture: Texture): void {
    replace(this.front, texture);
  }

  setBack(texture: Texture): void {
    replace(this.back, texture);
  }

  dispose(): void {
    this.group.traverse((object) => {
      if (object instanceof Mesh) {
        object.geometry.dispose();
        for (const material of [object.material].flat() as MeshStandardMaterial[]) {
          material.map?.dispose();
          material.dispose();
        }
      }
    });
  }
}

function paint(
  options: { map?: Texture; color?: number; side?: typeof DoubleSide },
  roughness = 0.62
): MeshStandardMaterial {
  // Sin curva de color: la portada se ve con sus colores originales.
  return new MeshStandardMaterial({ ...options, roughness, metalness: 0, toneMapped: false });
}

function replace(material: MeshStandardMaterial, texture: Texture): void {
  material.map?.dispose();
  material.map = texture;
  material.needsUpdate = true;
}

/** Lomo redondeado; la textura se lee de la contratapa (u = 0) a la portada (u = 1). */
function spineGeometry({ width, height, thickness }: BookDimensions): BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const bulge = thickness * 0.14;
  for (let i = 0; i <= SEGMENTS; i++) {
    const t = i / SEGMENTS;
    const x = -width / 2 - bulge * Math.sin(Math.PI * t);
    const z = (t - 0.5) * thickness;
    positions.push(x, -height / 2, z, x, height / 2, z);
    uvs.push(t, 0, t, 1);
    if (i < SEGMENTS) {
      const a = i * 2;
      indices.push(a, a + 2, a + 3, a, a + 3, a + 1);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}
