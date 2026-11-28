import {
  AgXToneMapping,
  DoubleSide,
  Group,
  Mesh,
  MeshBasicMaterial,
  Object3D,
  PerspectiveCamera,
  Points,
  PointsMaterial,
  Raycaster,
  Scene,
  Sprite,
  SpriteMaterial,
  SRGBColorSpace,
  Texture,
  TextureLoader,
  Vector2,
  WebGLRenderer
} from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { ShelfBook } from '../../../core/models';
import { PlacedBook, planShelves } from '../layout/shelf-layout';
import { Atmosphere, wearTexture } from './atmosphere';
import { clampRail, railPose, verticalFov } from './camera-rail';
import { buildFillerBooks } from './filler-books';
import { Insets } from './inspect-math';
import { Inspector } from './inspector';
import { buildLibrary } from './real-books';
import { RoomData } from './room-data';

const BAKED = ['lower', 'inner', 'upper', 'floor', 'ladder'];
const MAX_PIXEL_RATIO = 1.5;
/** Cuánto asoma el libro bajo el puntero, en metros. */
const HOVER_LIFT = 0.045;

export interface LibrarySceneOptions {
  canvas: HTMLCanvasElement;
  /** Carpeta con room.glb, books.json y las texturas, terminada en "/". */
  assets: string;
  reducedMotion: boolean;
  onProgress?: (fraction: number) => void;
}

/** Sala 3D: carga la exportación de Blender y mueve la cámara por el riel. */
export class LibraryScene {
  private readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly camera = new PerspectiveCamera(60, 1, 0.1, 40);
  private data?: RoomData;
  private atmosphere?: Atmosphere;
  private fillers?: Mesh;
  private library?: Group;
  private ladder?: Object3D;
  private readonly inspector: Inspector;
  private readonly books = new Map<number, { placed: PlacedBook; mesh: Object3D }>();
  /** Libros que están asomados o volviendo a su lugar, con los metros que salieron. */
  private readonly lifted = new Map<number, number>();
  private readonly raycaster = new Raycaster();
  private hovered: number | null = null;
  private rail = 0;
  private railTarget = 0;
  private look = { x: 0, y: 0 };
  private lookTarget = { x: 0, y: 0 };
  private previous = 0;
  private dirty = true;
  private disposed = false;

  /** Lanza un error si el navegador no puede crear un contexto WebGL. */
  constructor(private readonly options: LibrarySceneOptions) {
    this.renderer = new WebGLRenderer({
      canvas: options.canvas,
      antialias: true,
      powerPreference: 'high-performance'
    });
    this.renderer.toneMapping = AgXToneMapping;
    this.renderer.setClearColor(0x0b0704);
    this.inspector = new Inspector(this.camera, this.renderer.capabilities.getMaxAnisotropy(), options.reducedMotion);
  }

  async load(): Promise<void> {
    const { assets, onProgress } = this.options;
    const total = BAKED.length + 2;
    let done = 0;
    const track = async <T>(promise: Promise<T>): Promise<T> => {
      const value = await promise;
      onProgress?.(++done / total);
      return value;
    };

    const textureLoader = new TextureLoader();
    const gltfLoader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
    const [data, model, ...textures] = await Promise.all([
      track(fetchJson<RoomData>(`${assets}books.json`)),
      track(gltfLoader.loadAsync(`${assets}room.glb`)),
      ...BAKED.map((name) => track(textureLoader.loadAsync(`${assets}${name}.webp`)))
    ]);
    if (this.disposed) {
      return;
    }

    this.data = data;
    this.renderer.toneMappingExposure = 2 ** data.exposure;
    const byName = new Map(BAKED.map((name, i) => [name, this.bakedMaterial(textures[i])]));
    // El cielo de la ventana es la única superficie sin textura.
    const sky = new MeshBasicMaterial({ color: 0xfff6e4, toneMapped: false, side: DoubleSide });
    model.scene.traverse((object) => {
      if (object instanceof Mesh) {
        object.material = byName.get(groupName(object)) ?? sky;
      }
    });
    this.scene.add(model.scene);
    this.ladder = model.scene.getObjectByName('ladder');

    this.fillers = new Mesh(
      buildFillerBooks(data),
      new MeshBasicMaterial({ vertexColors: true, map: wearTexture(), side: DoubleSide })
    );
    this.scene.add(this.fillers);

    this.atmosphere = new Atmosphere(data);
    this.scene.add(this.atmosphere.group);

    this.resize();
    this.renderer.setAnimationLoop((time) => this.frame(time / 1000));
  }

  /**
   * Pone los libros del usuario en las repisas, sacando los genéricos que ocupaban
   * su lugar. Se llama después de `load()`; devuelve cuántos no entraron.
   */
  setLibrary(books: ShelfBook[]): number {
    if (this.disposed || !this.data || !this.fillers) {
      return 0;
    }
    const plan = planShelves(this.data, books);
    this.fillers.geometry.dispose();
    this.fillers.geometry = buildFillerBooks(this.data, plan.fillers);
    if (this.library) {
      this.scene.remove(this.library);
      release(this.library);
    }
    this.library = buildLibrary(this.data, plan, this.renderer.capabilities.getMaxAnisotropy());
    this.scene.add(this.library);
    this.inspector.finish();
    this.hovered = null;
    this.lifted.clear();
    this.books.clear();
    for (const placed of plan.books) {
      const mesh = this.library.getObjectByName(`book-${placed.book.id}`);
      if (mesh) {
        this.books.set(placed.book.id, { placed, mesh });
      }
    }
    this.dirty = true;
    return plan.unplaced;
  }

  /** Avanza por el riel `amount` radianes (positivo: hacia la derecha de la sala). */
  move(amount: number): void {
    if (!this.inspector.active) {
      this.railTarget = clampRail(this.railTarget + amount);
      this.dirty = true;
    }
  }

  /** Mirada leve que sigue al puntero; `x` e `y` entre -1 y 1. */
  point(x: number, y: number): void {
    if (!this.options.reducedMotion && !this.inspector.active) {
      this.lookTarget = { x, y };
    }
  }

  /** Libro propio visible en ese punto del canvas (píxeles CSS), o null. */
  pick(x: number, y: number): number | null {
    if (this.inspector.active) {
      return null;
    }
    const targets = [...this.books.values()].map((entry) => entry.mesh);
    // La escalera tapa lo que tiene detrás.
    if (this.ladder) {
      targets.push(this.ladder);
    }
    const [hit] = this.aim(x, y).intersectObjects(targets, true);
    return (hit?.object.userData['bookId'] as number | undefined) ?? null;
  }

  /** Asoma el libro bajo el puntero; con `null` los devuelve a su lugar. */
  hover(point: { x: number; y: number } | null): number | null {
    const id = point ? this.pick(point.x, point.y) : null;
    if (id !== null) {
      // La mirada se detiene para que el libro señalado no se corra bajo el puntero.
      this.lookTarget = { ...this.look };
    }
    if (id !== this.hovered) {
      this.hovered = id;
      if (id !== null && !this.lifted.has(id)) {
        this.lifted.set(id, 0);
      }
      this.dirty = true;
    }
    return id;
  }

  /** Saca el libro del estante y lo trae al centro, dejando libre el espacio `insets`. */
  open(bookId: number, insets: Insets): boolean {
    const entry = this.books.get(bookId);
    if (!entry || this.inspector.active) {
      return false;
    }
    this.hovered = null;
    this.lifted.delete(bookId);
    entry.mesh.position.set(0, 0, 0);
    // La cámara queda quieta mientras se mira el libro.
    this.railTarget = this.rail;
    this.lookTarget = { ...this.look };
    this.inspector.open(entry.placed, entry.mesh, insets);
    this.dirty = true;
    return true;
  }

  close(): void {
    this.inspector.close();
    this.dirty = true;
  }

  /** Gira el libro abierto según los píxeles arrastrados (o el paso de una flecha). */
  rotate(dx: number, dy: number, fling = true): void {
    this.inspector.rotate(dx * 0.009, dy * 0.007, fling);
    this.dirty = true;
  }

  hold(dragging: boolean): void {
    this.inspector.hold(dragging);
  }

  zoom(factor: number): void {
    this.inspector.zoom(factor);
    this.dirty = true;
  }

  /** Si el punto del canvas toca el libro abierto. */
  hitsOpenBook(x: number, y: number): boolean {
    return this.inspector.hits(this.aim(x, y));
  }

  setCover(bookId: number, image: ImageBitmap): void {
    this.dirty = this.inspector.setCover(bookId, image) || this.dirty;
  }

  setDescription(bookId: number, description: string | null): void {
    this.dirty = this.inspector.setDescription(bookId, description) || this.dirty;
  }

  private aim(x: number, y: number): Raycaster {
    const canvas = this.renderer.domElement;
    const point = new Vector2((x / (canvas.clientWidth || 1)) * 2 - 1, 1 - (y / (canvas.clientHeight || 1)) * 2);
    this.raycaster.setFromCamera(point, this.camera);
    return this.raycaster;
  }

  resize(): void {
    const canvas = this.renderer.domElement;
    const width = canvas.clientWidth || 1;
    const height = canvas.clientHeight || 1;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, MAX_PIXEL_RATIO));
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    if (this.data) {
      this.camera.fov = verticalFov(this.data.camera, this.camera.aspect);
    }
    this.camera.updateProjectionMatrix();
    this.dirty = true;
  }

  dispose(): void {
    this.disposed = true;
    this.renderer.setAnimationLoop(null);
    this.inspector.dispose();
    release(this.scene);
    this.renderer.dispose();
    this.renderer.forceContextLoss();
  }

  private bakedMaterial(texture: Texture): MeshBasicMaterial {
    texture.flipY = false; // convención de glTF
    texture.colorSpace = SRGBColorSpace;
    texture.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
    // La textura ya trae la curva de color de Blender: no se vuelve a mapear.
    return new MeshBasicMaterial({ map: texture, toneMapped: false, side: DoubleSide });
  }

  private frame(seconds: number): void {
    if (!this.data) {
      return;
    }
    const delta = Math.min(0.1, seconds - this.previous);
    this.previous = seconds;
    const still = this.options.reducedMotion;
    const ease = still ? 1 : 1 - Math.exp(-delta * 6);
    this.rail += (this.railTarget - this.rail) * ease;
    this.look.x += (this.lookTarget.x - this.look.x) * ease;
    this.look.y += (this.lookTarget.y - this.look.y) * ease;

    // Con movimiento reducido solo se redibuja cuando algo cambió.
    if (still && !this.dirty) {
      return;
    }
    this.dirty = false;
    if (!still) {
      this.atmosphere?.update(seconds);
    }
    const pose = railPose(this.data.camera, this.rail);
    this.camera.position.set(pose.x, pose.y, pose.z);
    this.camera.rotation.set(pose.pitch - this.look.y * 0.04, pose.yaw - this.look.x * 0.07, 0, 'YXZ');
    // Sigue redibujando hasta que los libros asomados terminen de moverse.
    this.dirty = this.slideBooks(ease);
    const canvas = this.renderer.domElement;
    this.inspector.update(delta, { width: canvas.clientWidth || 1, height: canvas.clientHeight || 1 });
    this.renderer.render(this.scene, this.camera);
    this.inspector.render(this.renderer);
  }

  /** Mueve los libros asomados hacia su destino; devuelve true si alguno sigue en viaje. */
  private slideBooks(ease: number): boolean {
    let moving = false;
    for (const [id, offset] of this.lifted) {
      const entry = this.books.get(id);
      const target = id === this.hovered ? HOVER_LIFT : 0;
      const next = Math.abs(target - offset) < 0.0005 ? target : offset + (target - offset) * Math.min(1, ease * 2);
      moving ||= next !== target;
      if (entry) {
        const theta = entry.placed.theta;
        entry.mesh.position.set(-Math.sin(theta) * next, 0, Math.cos(theta) * next);
      }
      if (next === 0 && id !== this.hovered) {
        this.lifted.delete(id);
      } else {
        this.lifted.set(id, next);
      }
    }
    return moving;
  }
}

/** Libera la memoria de video de un objeto y todos sus hijos. */
function release(root: Object3D): void {
  root.traverse((object) => {
    if (object instanceof Mesh || object instanceof Points || object instanceof Sprite) {
      // La geometría de los sprites es compartida por three.js.
      if (!(object instanceof Sprite)) {
        object.geometry.dispose();
      }
      const material = object.material as MeshBasicMaterial | PointsMaterial | SpriteMaterial;
      material.map?.dispose();
      material.dispose();
    }
  });
}

/** Nombre del grupo horneado al que pertenece una malla (o su nodo contenedor). */
function groupName(object: Object3D): string {
  let node: Object3D | null = object;
  while (node && !BAKED.includes(node.name) && node.name !== 'sky') {
    node = node.parent;
  }
  return node?.name ?? '';
}

async function fetchJson<T>(url: string): Promise<T> {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`No se pudo cargar ${url} (${response.status})`);
  }
  return response.json() as Promise<T>;
}
