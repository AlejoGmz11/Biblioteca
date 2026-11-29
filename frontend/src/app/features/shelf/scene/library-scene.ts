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
  Vector3,
  WebGLRenderer
} from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { ShelfBook } from '../../../core/models';
import { PlacedBook, planShelves } from '../layout/shelf-layout';
import { Atmosphere, wearTexture } from './atmosphere';
import { CameraPose, clampRail, railPose, verticalFov } from './camera-rail';
import { coverColor } from './cover-color';
import { buildFillerBooks } from './filler-books';
import { Insets } from './inspect-math';
import { Inspector } from './inspector';
import { ladderRotation, slidingLadder } from './ladder';
import {
  Level,
  arrival,
  clampLadder,
  clampTilt,
  clampUpper,
  climbPose,
  landing,
  slideAmount,
  upperPose
} from './levels';
import { buildLibrary, paintSpine } from './real-books';
import { Rgb, RoomData } from './room-data';

const BAKED = ['lower', 'inner', 'upper', 'floor', 'ladder', 'rail'];
const MAX_PIXEL_RATIO = 1.5;
/** Cuánto asoma el libro bajo el puntero, en metros. */
const HOVER_LIFT = 0.045;
/** Segundos que tarda la cámara en subir o bajar por la escalera. */
const CLIMB_SECONDS = 2.8;
const UP = new Vector3(0, 1, 0);

/** Lo que hay bajo un punto de la pantalla: un libro propio, la escalera o nada. */
export type Target = number | 'ladder' | null;

export interface LibrarySceneOptions {
  canvas: HTMLCanvasElement;
  /** Carpeta con room.glb, books.json y las texturas, terminada en "/". */
  assets: string;
  reducedMotion: boolean;
  onProgress?: (fraction: number) => void;
  onLevel?: (level: Level) => void;
}

interface Climb {
  lower: CameraPose;
  upper: CameraPose;
  ladder: number;
  to: 'lower' | 'upper';
  progress: number;
}

/** Sala 3D: carga la exportación de Blender y mueve la cámara por sus dos pisos. */
export class LibraryScene {
  private readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly camera = new PerspectiveCamera(60, 1, 0.1, 40);
  private data?: RoomData;
  private atmosphere?: Atmosphere;
  private fillers?: Mesh;
  private library?: Group;
  private ladder?: Group;
  /** Paredes, balcón y pisos: tapan lo que tienen detrás. */
  private readonly walls: Object3D[] = [];
  private level: Level = 'lower';
  private climb?: Climb;
  private ladderTheta = 0;
  private ladderTarget = 0;
  /** Punto de la escalera que se está arrastrando. */
  private readonly grip = new Vector3();
  private upper = 0;
  private upperTarget = 0;
  private tiltAngle = 0;
  private tiltTarget = 0;
  private readonly inspector: Inspector;
  private readonly books = new Map<number, { placed: PlacedBook; mesh: Mesh }>();
  /** Color de portada de los libros que ya la descargaron. */
  private readonly coverTones = new Map<number, Rgb>();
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
        const group = groupName(object);
        object.material = byName.get(group) ?? sky;
        if (group !== 'ladder' && group !== 'sky') {
          this.walls.push(object);
        }
      }
    });
    this.scene.add(model.scene);
    const ladder = model.scene.getObjectByName('ladder');
    if (ladder) {
      this.ladder = slidingLadder(ladder, data);
      this.scene.add(this.ladder);
    }
    this.ladderTheta = this.ladderTarget = data.ladder.theta;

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
    this.library = buildLibrary(plan, this.renderer.capabilities.getMaxAnisotropy());
    this.scene.add(this.library);
    this.inspector.finish();
    this.hovered = null;
    this.lifted.clear();
    this.books.clear();
    this.coverTones.clear();
    for (const placed of plan.books) {
      const mesh = this.library.getObjectByName(`book-${placed.book.id}`);
      if (mesh instanceof Mesh) {
        this.books.set(placed.book.id, { placed, mesh });
      }
    }
    this.dirty = true;
    return plan.unplaced;
  }

  /**
   * Recorre el piso donde está la cámara `amount` radianes (positivo: hacia la
   * derecha de la sala). Abajo, la cámara empuja la escalera si la alcanza.
   */
  move(amount: number): void {
    if (!this.data || this.inspector.active || this.level === 'moving') {
      return;
    }
    if (this.level === 'upper') {
      this.upperTarget = clampUpper(this.upperTarget + amount);
    } else {
      this.railTarget = clampRail(this.railTarget + amount);
      this.ladderTarget = clampLadder(this.ladderTarget, this.data.camera.theta + this.railTarget);
    }
    this.dirty = true;
  }

  /** Mira más arriba (positivo) o más abajo; solo desde el pasillo de arriba. */
  tilt(amount: number): void {
    if (this.level === 'upper' && !this.inspector.active) {
      this.tiltTarget = clampTilt(this.tiltTarget + amount);
      this.dirty = true;
    }
  }

  /** Mirada leve que sigue al puntero; `x` e `y` entre -1 y 1. */
  point(x: number, y: number): void {
    if (!this.options.reducedMotion && !this.inspector.active && this.level !== 'moving') {
      this.lookTarget = { x, y };
    }
  }

  /** Lo que se ve en ese punto del canvas (píxeles CSS). */
  pick(x: number, y: number): Target {
    if (this.inspector.active || this.level === 'moving') {
      return null;
    }
    const targets: Object3D[] = [...this.books.values()].map((entry) => entry.mesh);
    if (this.ladder) {
      targets.push(this.ladder);
    }
    const ray = this.aim(x, y);
    const [hit] = ray.intersectObjects(targets, true);
    if (!hit) {
      return null;
    }
    // El balcón y los estantes pueden estar por delante.
    const [wall] = ray.intersectObjects(this.walls, false);
    if (wall && wall.distance < hit.distance - 0.02) {
      return null;
    }
    return (hit.object.userData['bookId'] as number | undefined) ?? 'ladder';
  }

  /** Asoma el libro bajo el puntero; con `null` los devuelve a su lugar. */
  hover(point: { x: number; y: number } | null): Target {
    const target = point ? this.pick(point.x, point.y) : null;
    if (target !== null) {
      // La mirada se detiene para que lo señalado no se corra bajo el puntero.
      this.lookTarget = { ...this.look };
    }
    const id = typeof target === 'number' ? target : null;
    if (id !== this.hovered) {
      this.hovered = id;
      if (id !== null && !this.lifted.has(id)) {
        this.lifted.set(id, 0);
      }
      this.dirty = true;
    }
    return target;
  }

  /** Agarra la escalera para deslizarla; solo desde abajo. */
  grabLadder(x: number, y: number): boolean {
    if (this.level !== 'lower' || this.pick(x, y) !== 'ladder' || !this.ladder) {
      return false;
    }
    const [hit] = this.raycaster.intersectObject(this.ladder, true);
    this.grip.copy(hit.point);
    this.lookTarget = { ...this.look };
    return true;
  }

  /** Corre la escalera agarrada según los píxeles que se movió el puntero. */
  dragLadder(dx: number, dy: number): void {
    if (!this.data || this.level !== 'lower') {
      return;
    }
    const canvas = this.renderer.domElement;
    const step = 0.01;
    const from = this.grip.clone().project(this.camera);
    const to = this.grip.clone().applyAxisAngle(UP, -step).project(this.camera);
    const amount = slideAmount(dx, dy, [
      ((to.x - from.x) * canvas.clientWidth) / 2 / step,
      ((from.y - to.y) * canvas.clientHeight) / 2 / step
    ]);
    const theta = clampLadder(this.ladderTarget + amount, this.data.camera.theta + this.railTarget);
    this.grip.applyAxisAngle(UP, this.ladderTarget - theta);
    // Mientras se arrastra va pegada al puntero, sin suavizado.
    this.ladderTheta = this.ladderTarget = theta;
    this.dirty = true;
  }

  /** Sube o baja por la escalera; devuelve false si no se puede ahora. */
  climbTo(to: 'lower' | 'upper'): boolean {
    const data = this.data;
    if (!data || this.inspector.bookId !== null || this.level === 'moving' || this.level === to) {
      return false;
    }
    // Un libro que todavía está volviendo al estante se guarda de una vez.
    this.inspector.finish();
    this.hovered = null;
    const current = this.lookingFrom(
      to === 'upper' ? railPose(data.camera, this.rail) : upperPose(data, this.upper, this.tiltAngle)
    );
    if (to === 'upper') {
      this.upper = this.upperTarget = arrival(this.ladderTarget);
      this.tiltAngle = this.tiltTarget = 0;
      this.climb = { lower: current, upper: upperPose(data, this.upper, 0), ladder: this.ladderTarget, to, progress: 0 };
    } else {
      // La escalera corre por el riel hasta donde está la cámara.
      const { ladder, rail } = landing(data, this.upper);
      this.ladderTarget = ladder;
      this.rail = this.railTarget = rail;
      this.climb = { lower: railPose(data.camera, rail), upper: current, ladder, to, progress: 0 };
    }
    this.look = { x: 0, y: 0 };
    this.lookTarget = { x: 0, y: 0 };
    this.setLevel('moving');
    return true;
  }

  /** Saca el libro del estante y lo trae al centro, dejando libre el espacio `insets`. */
  open(bookId: number, insets: Insets): boolean {
    const entry = this.books.get(bookId);
    if (!entry || this.inspector.active || this.level === 'moving') {
      return false;
    }
    this.hovered = null;
    this.lifted.delete(bookId);
    entry.mesh.position.set(0, 0, 0);
    // La cámara queda quieta mientras se mira el libro.
    this.railTarget = this.rail;
    this.upperTarget = this.upper;
    this.tiltTarget = this.tiltAngle;
    this.lookTarget = { ...this.look };
    this.inspector.open(entry.placed, entry.mesh, insets, this.coverTones.get(bookId) ?? null);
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

  /**
   * Recibe la portada de un libro: el lomo toma su color de fondo y, si el libro
   * está abierto, también se muestra en la tapa. La imagen no se conserva.
   */
  setCover(bookId: number, image: ImageBitmap): void {
    const entry = this.books.get(bookId);
    if (this.disposed || !entry) {
      return;
    }
    let tone = this.coverTones.get(bookId) ?? null;
    if (!tone) {
      tone = coverColor(image);
      if (tone) {
        this.coverTones.set(bookId, tone);
        paintSpine(entry.mesh, entry.placed, tone, this.renderer.capabilities.getMaxAnisotropy());
        this.dirty = true;
      }
    }
    this.dirty = this.inspector.setCover(bookId, image, tone) || this.dirty;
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
    this.upper += (this.upperTarget - this.upper) * ease;
    this.tiltAngle += (this.tiltTarget - this.tiltAngle) * ease;
    this.ladderTheta += (this.ladderTarget - this.ladderTheta) * ease;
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
    const pose = this.lookingFrom(this.cameraPose(this.data, delta));
    this.camera.position.set(pose.x, pose.y, pose.z);
    this.camera.rotation.set(pose.pitch, pose.yaw, 0, 'YXZ');
    this.atmosphere?.face(this.camera.position);
    if (this.ladder) {
      this.ladder.rotation.y = ladderRotation(this.data, this.ladderTheta);
      // Para que los rayos de este mismo cuadro la encuentren donde se ve.
      this.ladder.updateMatrixWorld();
    }
    // Sigue redibujando hasta que los libros asomados terminen de moverse.
    this.dirty = this.slideBooks(ease) || this.climb !== undefined;
    const canvas = this.renderer.domElement;
    this.inspector.update(delta, { width: canvas.clientWidth || 1, height: canvas.clientHeight || 1 });
    this.renderer.render(this.scene, this.camera);
    this.inspector.render(this.renderer);
  }

  /** Dónde va la cámara en este cuadro, sin la mirada que sigue al puntero. */
  private cameraPose(data: RoomData, delta: number): CameraPose {
    const climb = this.climb;
    if (!climb) {
      return this.level === 'upper'
        ? upperPose(data, this.upper, this.tiltAngle)
        : railPose(data.camera, this.rail);
    }
    climb.progress = this.options.reducedMotion ? 1 : Math.min(1, climb.progress + delta / CLIMB_SECONDS);
    // El recorrido es de abajo hacia arriba; para bajar se anda al revés.
    const along = climb.to === 'upper' ? climb.progress : 1 - climb.progress;
    const pose = climbPose(data, climb.lower, climb.upper, climb.ladder, along);
    if (climb.progress === 1) {
      this.climb = undefined;
      this.setLevel(climb.to);
    }
    return pose;
  }

  private lookingFrom(pose: CameraPose): CameraPose {
    return { ...pose, yaw: pose.yaw - this.look.x * 0.07, pitch: pose.pitch - this.look.y * 0.04 };
  }

  private setLevel(level: Level): void {
    this.level = level;
    this.dirty = true;
    this.options.onLevel?.(level);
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
