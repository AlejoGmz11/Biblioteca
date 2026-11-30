import { clearApiCache } from './api-cache';

describe('clearApiCache', () => {
  const apiName = 'ngsw:/test:1:data:api-catalog:cache';
  const assetsName = 'ngsw:/test:abc:assets:app:cache';

  afterEach(async () => {
    await caches.delete(apiName);
    await caches.delete(assetsName);
  });

  it('empties the API responses, even for whoever already holds the cache, and keeps the app files', async () => {
    const api = await caches.open(apiName);
    await api.put('/api/books', new Response('[]'));
    const assets = await caches.open(assetsName);
    await assets.put('/main.js', new Response('x'));

    await clearApiCache(caches);

    expect(await api.match('/api/books')).toBeUndefined();
    expect(await assets.match('/main.js')).toBeDefined();
  });
});
