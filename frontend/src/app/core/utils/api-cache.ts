/** Cachés del service worker de Angular con respuestas de la API (los `dataGroups`). */
const API_CACHE = /^ngsw:.*:data:.*:cache$/;

/**
 * Vacía las respuestas de la API que guarda el service worker. Se guardan por URL,
 * no por cuenta: sin esto, otra cuenta podría verlas estando sin conexión.
 */
export async function clearApiCache(storage: CacheStorage): Promise<void> {
  const names = (await storage.keys()).filter((name) => API_CACHE.test(name));
  for (const name of names) {
    // Se borran las entradas y no la caché: el service worker mantiene abierta la
    // suya y seguiría sirviendo lo que tuviera dentro
    const cache = await storage.open(name);
    await Promise.all((await cache.keys()).map((request) => cache.delete(request)));
  }
}
