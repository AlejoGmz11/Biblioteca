import { Injectable, effect, inject, signal, untracked } from '@angular/core';
import { EbookFormat } from '../models';
import { AuthService } from './auth.service';
import { EBOOK_STORE, OfflineDbService } from './offline-db.service';

export interface CachedEbook {
  bookId: number;
  /** Cuenta que lo guardó; las copias anteriores a este dato no lo tienen. */
  userId?: number;
  title: string;
  author: string;
  format: EbookFormat;
  size: number;
  savedAt: number;
  blob: Blob;
}

export type CachedEbookSummary = Omit<CachedEbook, 'blob'>;

/**
 * Libros guardados para leer sin conexión. Se usa IndexedDB porque el
 * service worker de Angular no cachea descargas dinámicas grandes; aquí cabe
 * el archivo completo junto a los datos mínimos para abrir el lector offline.
 * Cada cuenta solo ve y abre las copias que guardó ella.
 */
@Injectable({ providedIn: 'root' })
export class EbookCacheService {
  private readonly db = inject(OfflineDbService);
  private readonly auth = inject(AuthService);

  /** Ids de los libros disponibles offline (para pintar el estado en la UI). */
  readonly cachedIds = signal<Set<number>>(new Set());

  constructor() {
    // Al cambiar de cuenta cambian los libros disponibles
    effect(() => {
      this.auth.user();
      untracked(() => void this.refreshIds());
    });
  }

  get available(): boolean {
    return this.db.available;
  }

  async get(bookId: number): Promise<CachedEbook | null> {
    if (!this.available) return null;
    const entry = await this.db.request<CachedEbook | undefined>(EBOOK_STORE, 'readonly', (store) =>
      store.get(bookId)
    );
    return entry && this.isOwn(entry) ? entry : null;
  }

  async save(entry: Omit<CachedEbook, 'userId'>): Promise<void> {
    const userId = this.auth.user()?.id;
    if (!this.available || userId === undefined) return;
    await this.db.request(EBOOK_STORE, 'readwrite', (store) => store.put({ ...entry, userId }));
    this.cachedIds.update((ids) => new Set(ids).add(entry.bookId));
  }

  async remove(bookId: number): Promise<void> {
    if (!(await this.get(bookId))) return;
    await this.db.request(EBOOK_STORE, 'readwrite', (store) => store.delete(bookId));
    this.cachedIds.update((ids) => {
      const next = new Set(ids);
      next.delete(bookId);
      return next;
    });
  }

  /** Resumen de lo guardado por la cuenta actual, sin los archivos. */
  async list(): Promise<CachedEbookSummary[]> {
    const entries = await this.all();
    return entries.filter((entry) => this.isOwn(entry)).map(({ blob: _blob, ...summary }) => summary);
  }

  /**
   * Asigna a la cuenta actual las copias sin dueño (guardadas por una versión
   * anterior) de los libros que el servidor confirme como suyos.
   */
  async claimUnowned(isMine: (bookId: number) => Promise<boolean>): Promise<void> {
    const userId = this.auth.user()?.id;
    if (!this.available || userId === undefined) return;
    const unowned = (await this.all()).filter((entry) => entry.userId === undefined);
    for (const entry of unowned) {
      if (!(await isMine(entry.bookId))) continue;
      if (this.auth.user()?.id !== userId) return; // cambió la cuenta entretanto
      await this.db.request(EBOOK_STORE, 'readwrite', (store) => store.put({ ...entry, userId }));
    }
    if (unowned.length) await this.refreshIds();
  }

  private async all(): Promise<CachedEbook[]> {
    if (!this.available) return [];
    return this.db.request<CachedEbook[]>(EBOOK_STORE, 'readonly', (store) => store.getAll());
  }

  private isOwn(entry: CachedEbook): boolean {
    const userId = this.auth.user()?.id;
    return userId !== undefined && entry.userId === userId;
  }

  private async refreshIds(): Promise<void> {
    try {
      const items = await this.list();
      this.cachedIds.set(new Set(items.map((i) => i.bookId)));
    } catch {
      // Sin IndexedDB utilizable (modo privado, cuota…): la app sigue funcionando sin offline
    }
  }
}
