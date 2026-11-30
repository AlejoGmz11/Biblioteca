import { Injectable, PLATFORM_ID, inject } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';

const DB_NAME = 'mylibrary';
/** 1: copias de libros · 2: cola de envíos pendientes. */
const DB_VERSION = 2;

export const EBOOK_STORE = 'ebooks';
export const OUTBOX_STORE = 'outbox';

/** Almacenes y su clave primaria. */
const STORES: readonly [name: string, keyPath: string][] = [
  [EBOOK_STORE, 'bookId'],
  [OUTBOX_STORE, 'id']
];

/** Base IndexedDB de la app, compartida por todo lo que funciona sin conexión. */
@Injectable({ providedIn: 'root' })
export class OfflineDbService {
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));
  private connection: Promise<IDBDatabase> | null = null;

  get available(): boolean {
    return this.isBrowser && 'indexedDB' in window;
  }

  /** Una sola petición; resuelve cuando su transacción confirma. */
  async request<T>(
    store: string,
    mode: IDBTransactionMode,
    work: (store: IDBObjectStore) => IDBRequest<T>
  ): Promise<T> {
    let request!: IDBRequest<T>;
    await this.transaction(store, mode, (objectStore) => (request = work(objectStore)));
    return request.result;
  }

  /** Varias operaciones atómicas sobre un almacén. */
  async transaction(
    store: string,
    mode: IDBTransactionMode,
    work: (store: IDBObjectStore) => void
  ): Promise<void> {
    const db = await this.open();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(store, mode);
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error);
      work(tx.objectStore(store));
    });
  }

  private open(): Promise<IDBDatabase> {
    this.connection ??= new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      let abandoned = false;
      request.onupgradeneeded = () => {
        const db = request.result;
        for (const [name, keyPath] of STORES) {
          // Solo se crea lo que falta: los libros ya guardados se conservan
          if (!db.objectStoreNames.contains(name)) {
            db.createObjectStore(name, { keyPath });
          }
        }
      };
      // Otra pestaña con la versión anterior impide actualizar: mejor fallar que quedar colgado
      request.onblocked = () => {
        abandoned = true;
        reject(new Error('Hay otra pestaña de MyLibrary abierta con una versión anterior'));
      };
      request.onsuccess = () => {
        const db = request.result;
        if (abandoned) {
          db.close();
          return;
        }
        // Una pestaña más nueva quiere actualizar: se le cede el paso
        db.onversionchange = () => {
          db.close();
          this.connection = null;
        };
        resolve(db);
      };
      request.onerror = () => reject(request.error);
    }).catch((error) => {
      this.connection = null; // el siguiente uso lo vuelve a intentar
      throw error;
    });
    return this.connection;
  }
}
