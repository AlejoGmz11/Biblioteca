import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, TestRequest, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { environment } from '../../../environments/environment';
import { ReadingEventDraft, ReadingSession } from '../models';
import { EBOOK_STORE, OUTBOX_STORE, OfflineDbService } from './offline-db.service';
import { PendingPosition, ReadingSyncService, choosePosition } from './reading-sync.service';

const SERVER_STAMP = '2026-11-30T10:00:00.000Z';

function session(over: Partial<ReadingSession> = {}): ReadingSession {
  return {
    id: 1, bookId: 1, status: 'READING', startDate: null, endDate: null, rating: null, notes: null,
    currentPage: null, ebookLocation: null, positionUpdatedAt: SERVER_STAMP, createdAt: '', ...over
  };
}

const ok = (data: unknown) => ({ success: true, message: 'OK', data, timestamp: '' });
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe('choosePosition', () => {
  const at = (iso: string) => Date.parse(iso);

  it('takes the server position when it is the newest', () => {
    const chosen = choosePosition(session({ currentPage: 80 }), { page: 20, savedAt: at('2026-11-29T00:00:00Z') });
    expect(chosen.currentPage).toBe(80);
  });

  it('takes the position of this device when it was read later', () => {
    const chosen = choosePosition(session({ ebookLocation: 'viejo' }), { cfi: 'nuevo', savedAt: at('2026-12-01T00:00:00Z') });
    expect(chosen.ebookLocation).toBe('nuevo');
  });

  it('prefers the server over positions saved without a date, and falls back to them', () => {
    expect(choosePosition(session({ currentPage: 80, positionUpdatedAt: null }), { page: 20 }).currentPage).toBe(80);
    expect(choosePosition(session({ positionUpdatedAt: null }), { page: 20 }).currentPage).toBe(20);
  });

  it('uses the device position when the book was opened without a session', () => {
    expect(choosePosition(null, { cfi: 'local', savedAt: 5 }).ebookLocation).toBe('local');
    expect(choosePosition(null, null)).toEqual({ currentPage: null, ebookLocation: null });
  });

  it('ignores what this device saved in a previous read', () => {
    const local = { page: 20, read: 1, savedAt: at('2026-12-01T00:00:00Z') };

    expect(choosePosition(session({ readNumber: 2 }), local).currentPage).toBeNull();
    expect(choosePosition(session({ readNumber: 1 }), local).currentPage).toBe(20);
  });

  it('starts over a book moved back to pending after reading it here', () => {
    const local = { page: 20, savedAt: at('2026-11-01T00:00:00Z') };

    expect(choosePosition(session({ status: 'PENDING' }), local).currentPage).toBeNull();
  });
});

describe('ReadingSyncService', () => {
  const bookId = 555_001;
  const url = `${environment.apiUrl}/books/${bookId}/session`;
  let sync: ReadingSyncService;
  let http: HttpTestingController;
  let db: OfflineDbService;

  const pending = () =>
    db.request<PendingPosition[]>(OUTBOX_STORE, 'readonly', (store) => store.getAll());
  const clearStores = async () => {
    await db.request(OUTBOX_STORE, 'readwrite', (store) => store.clear());
    await db.request(EBOOK_STORE, 'readwrite', (store) => store.clear());
  };

  /** La petición sale después de leer IndexedDB: hay que esperarla. */
  async function nextRequest(target = url): Promise<TestRequest> {
    for (let attempt = 0; attempt < 200; attempt++) {
      const [request] = http.match(target);
      if (request) return request;
      await pause(5);
    }
    throw new Error(`No se pidió ${target}`);
  }

  beforeEach(async () => {
    localStorage.clear();
    localStorage.setItem('mylibrary-access-token', 'token');
    localStorage.setItem('mylibrary-user', JSON.stringify({ id: 1, username: 'ana' }));
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])]
    });
    db = TestBed.inject(OfflineDbService);
    await clearStores();
    sync = TestBed.inject(ReadingSyncService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(async () => {
    await clearStores();
    localStorage.clear();
  });

  it('sends a saved position with its age and keeps the server stamp on the device', async () => {
    await sync.save(bookId, { currentPage: 12 });

    const request = await nextRequest();
    expect(request.request.method).toBe('PATCH');
    expect(request.request.body.currentPage).toBe(12);
    expect(request.request.body.positionAgeMs).toBeGreaterThanOrEqual(0);
    request.flush(ok(session({ currentPage: 12 })));
    await sync.flush();

    expect(await pending()).toEqual([]);
    expect(sync.localPosition(bookId)).toEqual({ page: 12, savedAt: Date.parse(SERVER_STAMP) });
  });

  it('keeps the position without network and sends it later', async () => {
    await sync.save(bookId, { ebookLocation: 'cfi-1' });
    (await nextRequest()).error(new ProgressEvent('error'));

    const retry = sync.flush();
    const request = await nextRequest();
    expect(request.request.body.ebookLocation).toBe('cfi-1');
    request.flush(ok(session({ ebookLocation: 'cfi-1' })));
    await retry;

    expect(await pending()).toEqual([]);
  });

  it('keeps the position while the server is down', async () => {
    await sync.save(bookId, { currentPage: 3 });
    (await nextRequest()).flush(null, { status: 504, statusText: 'Gateway Timeout' });

    const retry = sync.flush();
    const request = await nextRequest();
    expect(await pending()).toHaveSize(1);
    request.flush(ok(session({ currentPage: 3 })));
    await retry;
  });

  it('drops a position the server will never accept', async () => {
    await sync.save(bookId, { currentPage: 3 });
    (await nextRequest()).flush(null, { status: 404, statusText: 'Not Found' });
    await sync.flush();

    expect(await pending()).toEqual([]);
  });

  it('does not send positions queued by another account', async () => {
    const other: PendingPosition = {
      id: `position:2:${bookId}`, userId: 2, kind: 'position', bookId, position: { currentPage: 9 }, capturedAt: 1
    };
    await db.request(OUTBOX_STORE, 'readwrite', (store) => store.put(other));

    await sync.flush();

    http.expectNone(url);
    expect(await pending()).toEqual([other]);
  });

  it('keeps a newer position saved while the previous one was being sent', async () => {
    await sync.save(bookId, { currentPage: 10 });
    const first = await nextRequest();
    await pause(5);
    await sync.save(bookId, { currentPage: 11 });
    first.flush(ok(session({ currentPage: 10 })));

    const second = await nextRequest();
    expect(second.request.body.currentPage).toBe(11);
    expect(sync.localPosition(bookId)?.page).toBe(11);
    second.flush(ok(session({ currentPage: 11 })));
    await sync.flush();

    expect(await pending()).toEqual([]);
  });

  const eventsUrl = `${environment.apiUrl}/reading-events`;
  const stretch = (clientId: string): ReadingEventDraft => ({
    clientId, bookId, day: '2026-12-01', from: 0, to: 0.1, source: 'READER'
  });

  it('sends the reading stretches in one batch and forgets the rejected ones', async () => {
    await sync.recordReading([stretch('a'), stretch('b')]);

    const request = await nextRequest(eventsUrl);
    expect(request.request.method).toBe('POST');
    expect(request.request.body.events).toEqual([stretch('a'), stretch('b')]);
    request.flush(ok({ accepted: ['a'], rejected: [{ clientId: 'b', reason: 'Fecha no válida' }] }));
    await sync.flush();

    expect(await pending()).toEqual([]);
  });

  it('keeps the reading stretches without network', async () => {
    await sync.recordReading([stretch('a')]);
    (await nextRequest(eventsUrl)).error(new ProgressEvent('error'));

    const retry = sync.flush();
    const request = await nextRequest(eventsUrl);
    expect(await pending()).toHaveSize(1);
    request.flush(ok({ accepted: ['a'], rejected: [] }));
    await retry;

    expect(await pending()).toEqual([]);
  });

  it('does not take as its own the position of a book that was started again', async () => {
    await sync.save(bookId, { currentPage: 90, readNumber: 1 });
    (await nextRequest()).flush(ok(session({ readNumber: 2 })));
    await sync.flush();

    expect(sync.localPosition(bookId)).toEqual(jasmine.objectContaining({ page: 90, read: 1 }));
    expect(await pending()).toEqual([]);
  });

  it('claims copies saved without an owner only if the book belongs to the account', async () => {
    const copy = (id: number) => ({
      bookId: id, title: 't', author: 'a', format: 'PDF', size: 1, savedAt: 1, blob: new Blob(['x'])
    });
    await db.request(EBOOK_STORE, 'readwrite', (store) => store.put(copy(1)));
    await db.request(EBOOK_STORE, 'readwrite', (store) => store.put(copy(2)));

    window.dispatchEvent(new Event('online'));
    (await nextRequest(`${environment.apiUrl}/books/1`)).flush(ok({ id: 1 }));
    (await nextRequest(`${environment.apiUrl}/books/2`)).flush(null, { status: 404, statusText: 'Not Found' });
    await pause(50);

    const owners = await db.request<{ bookId: number; userId?: number }[]>(EBOOK_STORE, 'readonly', (store) =>
      store.getAll()
    );
    expect(owners.map((entry) => entry.userId)).toEqual([1, undefined]);
  });
});
