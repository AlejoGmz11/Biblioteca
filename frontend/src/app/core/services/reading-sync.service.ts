import { DestroyRef, Injectable, NgZone, PLATFORM_ID, effect, inject, untracked } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { firstValueFrom, timeout } from 'rxjs';
import { ReadingEventDraft, ReadingSession, SessionPatch } from '../models';
import { AuthService } from './auth.service';
import { BookService } from './book.service';
import { EbookCacheService } from './ebook-cache.service';
import { OUTBOX_STORE, OfflineDbService } from './offline-db.service';
import { ReadingHistoryService } from './reading-history.service';

/** Dónde va la lectura: página (PDF) o CFI (EPUB), con el avance y de qué lectura es. */
export type ReadingPosition = Pick<SessionPatch, 'currentPage' | 'ebookLocation' | 'progress' | 'readNumber'>;

/** Última posición conocida en este dispositivo (en localStorage: se lee al instante y sin red). */
export interface LocalPosition {
  page?: number;
  cfi?: string;
  progress?: number;
  /** Número de lectura; sin él es la primera. */
  read?: number;
  /** Cuándo se leyó; una vez enviada, la marca que le puso el servidor. */
  savedAt?: number;
}

/** Posición pendiente de enviar. Hay una por cuenta y libro: la última gana. */
export interface PendingPosition {
  id: string;
  userId: number;
  kind: 'position';
  bookId: number;
  position: ReadingPosition;
  capturedAt: number;
}

/** Tramo leído pendiente de enviar. */
export interface PendingEvent {
  id: string;
  userId: number;
  kind: 'event';
  bookId: number;
  event: ReadingEventDraft;
  capturedAt: number;
}

export type PendingItem = PendingPosition | PendingEvent;

/** Lo que la API admite en un lote de tramos. */
const EVENT_BATCH = 200;
const RETRY_INTERVAL_MS = 60_000;
const SEND_TIMEOUT_MS = 10_000;
/** Respuestas que no van a cambiar por reintentar: libro borrado o dato rechazado. */
const PERMANENT_ERRORS = [400, 404, 409, 422];

const localKey = (bookId: number) => `mylibrary-reader-pos-${bookId}`;

/**
 * Posición con la que abrir un libro: la más reciente entre la del servidor y la
 * de este dispositivo. Lo que a una le falte se completa con la otra.
 */
export function choosePosition(session: ReadingSession | null, local: LocalPosition | null): ReadingPosition {
  const serverAt = session?.positionUpdatedAt ? Date.parse(session.positionUpdatedAt) : 0;
  // Lo anotado aquí en una lectura anterior, o antes de pasar el libro a Pendiente, ya no vale
  const stale =
    !!session &&
    ((local?.read ?? 1) !== (session.readNumber ?? 1) ||
      (session.status === 'PENDING' && serverAt > (local?.savedAt ?? 0)));
  const device = stale ? null : local;
  const pages = [session?.currentPage, device?.page];
  const locations = [session?.ebookLocation, device?.cfi];
  if ((device?.savedAt ?? 0) > serverAt) {
    pages.reverse();
    locations.reverse();
  }
  return {
    currentPage: pages[0] ?? pages[1] ?? null,
    ebookLocation: locations[0] ?? locations[1] ?? null
  };
}

/**
 * Guarda el avance de lectura aunque no haya conexión: cada posición se anota en
 * el dispositivo y queda en cola, igual que los tramos leídos, hasta que el
 * servidor la recibe. La cola se vacía al guardar, al entrar, al recuperar la
 * red y cada minuto.
 */
@Injectable({ providedIn: 'root' })
export class ReadingSyncService {
  private readonly auth = inject(AuthService);
  private readonly books = inject(BookService);
  private readonly history = inject(ReadingHistoryService);
  private readonly ebooks = inject(EbookCacheService);
  private readonly db = inject(OfflineDbService);
  private queue: Promise<void> = Promise.resolve();

  constructor() {
    if (!isPlatformBrowser(inject(PLATFORM_ID))) return;
    const zone = inject(NgZone);
    const destroyRef = inject(DestroyRef);

    effect(() => {
      if (this.auth.user()) untracked(() => void this.syncAll());
    });

    // El temporizador se registra fuera de Angular (no cuenta para la estabilidad de la
    // app), pero el envío corre dentro: un 401 sin renovación cierra sesión y navega
    const onOnline = () => zone.run(() => void this.syncAll());
    zone.runOutsideAngular(() => {
      window.addEventListener('online', onOnline);
      const retry = setInterval(() => zone.run(() => void this.flush()), RETRY_INTERVAL_MS);
      destroyRef.onDestroy(() => {
        window.removeEventListener('online', onOnline);
        clearInterval(retry);
      });
    });
  }

  /** Anota la posición en este dispositivo y la deja en cola para el servidor. */
  async save(bookId: number, position: ReadingPosition): Promise<void> {
    const userId = this.auth.user()?.id;
    if (userId === undefined) return;
    const capturedAt = Date.now();
    this.writeLocal(bookId, {
      page: position.currentPage ?? undefined,
      cfi: position.ebookLocation ?? undefined,
      progress: position.progress,
      read: position.readNumber,
      savedAt: capturedAt
    });
    const pending: PendingPosition = {
      id: `position:${userId}:${bookId}`,
      userId,
      kind: 'position',
      bookId,
      position,
      capturedAt
    };
    try {
      await this.db.request(OUTBOX_STORE, 'readwrite', (store) => store.put(pending));
    } catch {
      // Sin IndexedDB (modo privado, cuota…) se envía directo, sin cola
      await this.sendPosition(pending).catch(() => {});
      return;
    }
    void this.flush();
  }

  /** Deja en cola los tramos leídos; reenviarlos no los duplica. */
  async recordReading(events: ReadingEventDraft[]): Promise<void> {
    const userId = this.auth.user()?.id;
    if (userId === undefined || events.length === 0) return;
    const capturedAt = Date.now();
    const pending = events.map(
      (event): PendingEvent => ({
        id: `event:${event.clientId}`,
        userId,
        kind: 'event',
        bookId: event.bookId,
        event,
        capturedAt
      })
    );
    try {
      await this.db.transaction(OUTBOX_STORE, 'readwrite', (store) => pending.forEach((item) => store.put(item)));
    } catch {
      await this.sendEvents(pending).catch(() => {});
      return;
    }
    void this.flush();
  }

  /** Envía lo pendiente de la cuenta actual. Las llamadas se encadenan: nunca hay dos a la vez. */
  flush(): Promise<void> {
    this.queue = this.queue.then(() => this.sendPending()).catch(() => {});
    return this.queue;
  }

  localPosition(bookId: number): LocalPosition | null {
    try {
      const raw = localStorage.getItem(localKey(bookId));
      return raw ? (JSON.parse(raw) as LocalPosition) : null;
    } catch {
      return null;
    }
  }

  private async syncAll(): Promise<void> {
    await this.flush();
    const userId = this.auth.user()?.id;
    if (userId === undefined) return;
    await this.ebooks.claimUnowned((bookId) => this.ownsBook(userId, bookId)).catch(() => {});
  }

  private async ownsBook(userId: number, bookId: number): Promise<boolean> {
    if (!this.auth.isStoredSession(userId)) return false;
    return firstValueFrom(this.books.get(bookId).pipe(timeout(SEND_TIMEOUT_MS))).then(
      () => true,
      () => false
    );
  }

  private async sendPending(): Promise<void> {
    const userId = this.auth.user()?.id;
    if (userId === undefined) return;
    const all = await this.db.request<PendingItem[]>(OUTBOX_STORE, 'readonly', (store) => store.getAll());
    const own = all.filter((item) => item.userId === userId).sort((a, b) => a.capturedAt - b.capturedAt);

    // Cada posición va por separado; los tramos, por lotes
    const sends = own
      .filter((item) => item.kind === 'position')
      .map((item) => ({ items: [item] as PendingItem[], run: () => this.sendPosition(item) }));
    const events = own.filter((item) => item.kind === 'event');
    for (let start = 0; start < events.length; start += EVENT_BATCH) {
      const batch = events.slice(start, start + EVENT_BATCH);
      sends.push({ items: batch, run: () => this.sendEvents(batch) });
    }

    for (const { items, run } of sends) {
      // Si cambió la cuenta (también desde otra pestaña), se enviaría con un token ajeno
      if (this.auth.user()?.id !== userId || !this.auth.isStoredSession(userId)) return;
      try {
        await run();
      } catch (error) {
        const status = error instanceof HttpErrorResponse ? error.status : 0;
        if (!PERMANENT_ERRORS.includes(status)) {
          if (status >= 500) continue; // falla este; los demás pueden entrar
          return; // sin red o sin sesión: se reintenta más tarde
        }
      }
      for (const item of items) await this.discard(item);
    }
  }

  /** El servidor contesta cuáles aceptó y cuáles no valen: en ambos casos ya no se reintentan. */
  private async sendEvents(items: PendingEvent[]): Promise<void> {
    await firstValueFrom(
      this.history.sendEvents(items.map((item) => item.event)).pipe(timeout(SEND_TIMEOUT_MS))
    );
  }

  private async sendPosition(item: PendingPosition): Promise<void> {
    const session = await firstValueFrom(
      this.books
        .updateSession(item.bookId, {
          ...item.position,
          positionAgeMs: Math.max(0, Date.now() - item.capturedAt)
        })
        .pipe(timeout(SEND_TIMEOUT_MS))
    );
    this.adoptServerPosition(item, session);
  }

  /** Tras enviar, la copia local pasa a reflejar lo que quedó en el servidor. */
  private adoptServerPosition(sent: PendingPosition, session: ReadingSession): void {
    const local = this.localPosition(sent.bookId);
    if (!session.positionUpdatedAt || local?.savedAt !== sent.capturedAt) return;
    // El libro se volvió a empezar entretanto: la copia queda marcada como de la lectura anterior
    const read = sent.position.readNumber;
    if (read !== undefined && session.readNumber !== undefined && read !== session.readNumber) return;
    this.writeLocal(sent.bookId, {
      page: session.currentPage ?? local.page,
      cfi: session.ebookLocation ?? local.cfi,
      progress: session.progress ?? local.progress,
      read: session.readNumber,
      savedAt: Date.parse(session.positionUpdatedAt)
    });
  }

  /** Quita el envío de la cola, salvo que entretanto se haya anotado una posición más nueva. */
  private discard(sent: PendingItem): Promise<void> {
    return this.db.transaction(OUTBOX_STORE, 'readwrite', (store) => {
      const current = store.get(sent.id);
      current.onsuccess = () => {
        if ((current.result as PendingItem | undefined)?.capturedAt === sent.capturedAt) {
          store.delete(sent.id);
        }
      };
    });
  }

  private writeLocal(bookId: number, position: LocalPosition): void {
    try {
      localStorage.setItem(localKey(bookId), JSON.stringify(position));
    } catch {
      /* sin almacenamiento local: no pasa nada */
    }
  }
}
