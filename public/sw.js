/* December Together runtime cache. Keep this version stable until the cache contract changes. */
const CACHE_VERSION = 'v1';
const CACHE_PREFIX = 'december-together-';
const SHELL_CACHE = `${CACHE_PREFIX}shell-${CACHE_VERSION}`;
const ASSET_CACHE = `${CACHE_PREFIX}assets-${CACHE_VERSION}`;

const scopeUrl = new URL(self.registration.scope);
const shellUrl = scopeUrl.toString();

function isSameOrigin(request) {
  return new URL(request.url).origin === self.location.origin;
}

function isStaticAsset(request, url) {
  if (request.destination === 'script' || request.destination === 'style' || request.destination === 'font' || request.destination === 'image') return true;
  return url.pathname.endsWith('.glb') || /-[A-Za-z0-9_-]{8,}\.(?:js|css|glb|woff2)$/.test(url.pathname);
}

async function putIfValid(cacheName, request, response) {
  if (!response.ok || response.type === 'opaque') return response;
  const cache = await caches.open(cacheName);
  await cache.put(request, response.clone());
  return response;
}

async function networkFirst(request) {
  try {
    return await putIfValid(SHELL_CACHE, request, await fetch(request));
  } catch {
    return (await caches.match(request)) ?? (await caches.match(shellUrl));
  }
}

async function cacheFirst(request) {
  const cached = await caches.match(request);
  if (cached) return cached;
  return putIfValid(ASSET_CACHE, request, await fetch(request));
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(SHELL_CACHE)
      .then((cache) => cache.add(shellUrl))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys
        .filter((key) => key.startsWith(CACHE_PREFIX) && key !== SHELL_CACHE && key !== ASSET_CACHE)
        .map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || !isSameOrigin(request) || url.pathname.endsWith('/sw.js')) return;

  if (request.mode === 'navigate' || request.destination === 'document') {
    event.respondWith(networkFirst(request));
  } else if (isStaticAsset(request, url)) {
    event.respondWith(cacheFirst(request));
  }
});
