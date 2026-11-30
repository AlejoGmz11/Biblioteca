import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { User } from '../models';
import { AuthService } from './auth.service';
import { CachedEbook, EbookCacheService } from './ebook-cache.service';
import { EBOOK_STORE, OfflineDbService } from './offline-db.service';

const user = (id: number): User => ({
  id, username: `user${id}`, email: '', avatarUrl: null, readingGoal: null, createdAt: ''
});

describe('EbookCacheService (IndexedDB)', () => {
  let service: EbookCacheService;
  let auth: AuthService;
  let db: OfflineDbService;
  // Id improbable para no chocar con otros tests que compartan la base de datos
  const bookId = 987_654;

  const entry = (blob = new Blob(['%PDF-1.4'], { type: 'application/pdf' })): Omit<CachedEbook, 'userId'> => ({
    bookId, title: 'Dune', author: 'Herbert', format: 'PDF', size: blob.size, savedAt: 1, blob
  });
  const wipe = () => db.request(EBOOK_STORE, 'readwrite', (store) => store.clear());

  beforeEach(async () => {
    localStorage.clear();
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])]
    });
    auth = TestBed.inject(AuthService);
    auth.updateStoredUser(user(1));
    db = TestBed.inject(OfflineDbService);
    await wipe();
    service = TestBed.inject(EbookCacheService);
  });

  afterEach(async () => {
    await wipe();
    localStorage.clear();
  });

  it('is available in the browser', () => {
    expect(service.available).toBeTrue();
  });

  it('saves, lists, reads and removes a book', async () => {
    await service.save(entry());

    expect(service.cachedIds().has(bookId)).toBeTrue();
    const summary = (await service.list()).find((s) => s.bookId === bookId);
    expect(summary?.title).toBe('Dune');
    expect(summary && 'blob' in summary).toBeFalse();

    const saved = await service.get(bookId);
    expect(saved?.format).toBe('PDF');
    expect(saved?.userId).toBe(1);
    expect(await saved!.blob.text()).toBe('%PDF-1.4');

    await service.remove(bookId);
    expect(service.cachedIds().has(bookId)).toBeFalse();
    expect(await service.get(bookId)).toBeNull();
  });

  it('does not show, open or delete the copies of another account', async () => {
    await service.save(entry());

    auth.updateStoredUser(user(2));

    expect(await service.get(bookId)).toBeNull();
    expect(await service.list()).toEqual([]);
    await service.remove(bookId);

    auth.updateStoredUser(user(1));
    expect(await service.get(bookId)).not.toBeNull();
  });

  it('assigns a copy without owner only after confirming it belongs to the account', async () => {
    await db.request(EBOOK_STORE, 'readwrite', (store) => store.put(entry()));
    expect(await service.get(bookId)).toBeNull();

    await service.claimUnowned(async () => false);
    expect(await service.get(bookId)).toBeNull();

    await service.claimUnowned(async () => true);
    expect((await service.get(bookId))?.userId).toBe(1);
    expect(service.cachedIds().has(bookId)).toBeTrue();
  });
});
