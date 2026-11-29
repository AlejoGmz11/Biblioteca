/**
 * Vista de inspección: el libro sale del estante, llega al centro con la sala
 * oscurecida, se puede girar y acercar, y vuelve a su lugar.
 */
import {
  AmbientLight,
  DirectionalLight,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  Object3D,
  OrthographicCamera,
  PerspectiveCamera,
  PlaneGeometry,
  Quaternion,
  Raycaster,
  Scene,
  Vector3,
  WebGLRenderer
} from 'three';
import { PlacedBook } from '../layout/shelf-layout';
import { polar } from './camera-rail';
import { ShelfBook } from '../../../core/models';
import { backCover, frontCover } from './cover-texture';
import { InspectBook } from './inspect-book';
import { Insets, bezier, clampPitch, clampZoom, easeInOut, frameBook } from './inspect-math';
import { Rgb } from './room-data';
import { leatherColor, spineTexture } from './spine-texture';

const DURATION = 0.8;
const DIM = 0.8;
/** Ancho de tapa respecto del alto. */
const COVER_RATIO = 0.66;
/** Giro inicial: deja ver el lomo junto a la portada. */
const START_YAW = 0.42;
const UP = new Vector3(0, 1, 0);
const AXIS_X = new Vector3(1, 0, 0);
/** Radianes por cuadro (a 60 fps) con los que puede seguir girando al soltarlo. */
const MAX_SPIN = 0.07;

const capped = (value: number) => Math.min(MAX_SPIN, Math.max(-MAX_SPIN, value * 0.6));

interface Session {
  placed: PlacedBook;
  /** La malla del estante, oculta mientras el libro está afuera. */
  source: Object3D;
  book: InspectBook;
  size: { width: number; height: number; thickness: number };
  /** Color del lomo, los cantos y la contratapa. */
  leather: Rgb;
  description: string | null;
  shelfPosition: Vector3;
  shelfRotation: Quaternion;
  pullPosition: Vector3;
  progress: number;
  closing: boolean;
  yaw: number;
  pitch: number;
  spin: { yaw: number; pitch: number };
  zoom: number;
}

export class Inspector {
  private readonly scene = new Scene();
  private readonly light = new DirectionalLight(0xfff2e0, 1.7);
  private readonly shade = new Scene();
  private readonly shadeCamera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly shadeMaterial = new MeshBasicMaterial({
    color: 0x070403,
    transparent: true,
    opacity: 0,
    depthTest: false,
    toneMapped: false
  });
  private session?: Session;
  private insets: Insets = { left: 0, bottom: 0 };
  private dragging = false;

  constructor(
    private readonly camera: PerspectiveCamera,
    private readonly anisotropy: number,
    private readonly instant: boolean
  ) {
    this.scene.add(new AmbientLight(0xfff0dc, 1.65), this.light, this.light.target);
    this.shade.add(new Mesh(new PlaneGeometry(2, 2), this.shadeMaterial));
  }

  /** Hay un libro afuera del estante, aunque ya esté volviendo. */
  get active(): boolean {
    return this.session !== undefined;
  }

  get bookId(): number | null {
    return this.session && !this.session.closing ? this.session.placed.book.id : null;
  }

  /** `coverTone` es el color de la portada, si ya se conoce. */
  open(placed: PlacedBook, source: Object3D, insets: Insets, coverTone: Rgb | null): void {
    this.finish();
    const book: ShelfBook = placed.book;
    const size = { width: placed.height * COVER_RATIO, height: placed.height, thickness: placed.width };
    const leather = coverTone ?? leatherColor(placed.color, placed.category, book.id);
    const inspected = new InspectBook(size, leather, {
      spine: spineTexture(book, leather, size.thickness / size.height, this.anisotropy),
      front: frontCover(book, leather, null, this.anisotropy),
      back: backCover(book, leather, null, this.anisotropy)
    });

    // Postura en el estante: el lomo hacia la sala y las tapas hacia la pared.
    const theta = placed.theta;
    const outward = new Vector3(Math.sin(theta), 0, -Math.cos(theta));
    const along = new Vector3(Math.cos(theta), 0, Math.sin(theta));
    const shelfPosition = new Vector3(
      ...polar(theta, placed.radius - 0.008 + size.width / 2, placed.z + size.height / 2)
    );
    const shelfRotation = new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(outward, UP, along));

    this.insets = insets;
    this.session = {
      placed,
      source,
      book: inspected,
      size,
      leather,
      description: null,
      shelfPosition,
      shelfRotation,
      pullPosition: shelfPosition.clone().addScaledVector(outward, -0.42),
      progress: this.instant ? 1 : 0,
      closing: false,
      yaw: START_YAW,
      pitch: 0.06,
      spin: { yaw: 0, pitch: 0 },
      zoom: 1
    };
    source.visible = false;
    inspected.group.position.copy(shelfPosition);
    inspected.group.quaternion.copy(shelfRotation);
    this.scene.add(inspected.group);
  }

  close(): void {
    if (this.session) {
      this.session.closing = true;
      if (this.instant) {
        this.finish();
      }
    }
  }

  setCover(bookId: number, image: ImageBitmap, coverTone: Rgb | null): boolean {
    const session = this.session;
    if (!session || session.placed.book.id !== bookId) {
      return false;
    }
    const { placed, size, book } = session;
    session.book.setFront(frontCover(placed.book, session.leather, image, this.anisotropy));
    // La portada llegó con el libro ya afuera: lomo, cantos y contratapa se ponen a juego.
    if (coverTone && coverTone !== session.leather) {
      session.leather = coverTone;
      session.book.setColor(coverTone);
      session.book.setSpine(spineTexture(placed.book, coverTone, size.thickness / size.height, this.anisotropy));
      session.book.setBack(backCover(placed.book, coverTone, session.description, this.anisotropy));
    }
    return true;
  }

  setDescription(bookId: number, description: string | null): boolean {
    const session = this.session;
    if (!session || session.placed.book.id !== bookId) {
      return false;
    }
    session.description = description;
    session.book.setBack(backCover(session.placed.book, session.leather, description, this.anisotropy));
    return true;
  }

  /** Gira el libro; las medidas son radianes. Con `fling` queda girando al soltarlo. */
  rotate(yaw: number, pitch: number, fling: boolean): void {
    const session = this.session;
    if (session && !session.closing) {
      session.yaw += yaw;
      session.pitch = clampPitch(session.pitch + pitch);
      session.spin = fling ? { yaw: capped(yaw), pitch: capped(pitch) } : { yaw: 0, pitch: 0 };
    }
  }

  /** Mientras se arrastra no hay inercia; al soltar sigue girando y se frena. */
  hold(dragging: boolean): void {
    this.dragging = dragging;
    if (dragging && this.session) {
      this.session.spin = { yaw: 0, pitch: 0 };
    }
  }

  zoom(factor: number): void {
    if (this.session) {
      this.session.zoom = clampZoom(this.session.zoom * factor);
    }
  }

  hits(raycaster: Raycaster): boolean {
    return !!this.session && raycaster.intersectObject(this.session.book.group, true).length > 0;
  }

  /** Avanza la animación; devuelve true si cambió algo que haya que redibujar. */
  update(delta: number, viewport: { width: number; height: number }): boolean {
    const session = this.session;
    if (!session) {
      return false;
    }
    const step = this.instant ? 1 : delta / DURATION;
    session.progress = Math.min(1, Math.max(0, session.progress + (session.closing ? -step : step)));
    if (session.closing && session.progress === 0) {
      this.finish();
      return true;
    }

    if (!this.instant && !session.closing) {
      if (!this.dragging) {
        session.yaw += session.spin.yaw * delta * 60;
        session.pitch = clampPitch(session.pitch + session.spin.pitch * delta * 60);
      }
      // Con el puntero quieto antes de soltar, el impulso se apaga.
      const decay = Math.exp(-delta * (this.dragging ? 20 : 5));
      session.spin = { yaw: session.spin.yaw * decay, pitch: session.spin.pitch * decay };
    }

    const { width, height, thickness } = session.size;
    const frame = frameBook({ width: width + thickness, height }, viewport, this.camera.fov, this.insets);
    const basis = (x: number, y: number, z: number) => new Vector3(x, y, z).applyQuaternion(this.camera.quaternion);
    const target = this.camera.position
      .clone()
      .addScaledVector(basis(0, 0, -1), frame.distance / session.zoom)
      .addScaledVector(basis(1, 0, 0), frame.right / session.zoom)
      .addScaledVector(basis(0, 1, 0), frame.up / session.zoom);
    const facing = this.camera.quaternion
      .clone()
      .multiply(new Quaternion().setFromAxisAngle(AXIS_X, session.pitch))
      .multiply(new Quaternion().setFromAxisAngle(UP, session.yaw));

    const eased = easeInOut(session.progress);
    const { shelfPosition: from, pullPosition: via } = session;
    session.book.group.position.set(
      bezier(from.x, via.x, target.x, eased),
      bezier(from.y, via.y, target.y, eased),
      bezier(from.z, via.z, target.z, eased)
    );
    session.book.group.quaternion.copy(session.shelfRotation).slerp(facing, eased);
    this.shadeMaterial.opacity = DIM * eased;

    // La luz entra desde arriba, apenas a la izquierda: en la postura inicial
    // ilumina parejo el lomo y la portada.
    this.light.position.copy(target).add(basis(-0.35, 0.8, 1));
    this.light.target.position.copy(target);
    return true;
  }

  /** Se dibuja encima de la sala ya renderizada. */
  render(renderer: WebGLRenderer): void {
    if (!this.session) {
      return;
    }
    renderer.autoClear = false;
    renderer.render(this.shade, this.shadeCamera);
    renderer.clearDepth();
    renderer.render(this.scene, this.camera);
    renderer.autoClear = true;
  }

  /** Devuelve el libro a su lugar sin animación. */
  finish(): void {
    const session = this.session;
    if (session) {
      session.source.visible = true;
      this.scene.remove(session.book.group);
      session.book.dispose();
      this.session = undefined;
      this.shadeMaterial.opacity = 0;
    }
  }

  dispose(): void {
    this.finish();
    this.shadeMaterial.dispose();
  }
}
