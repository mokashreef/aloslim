const CACHE_VERSION = 'v4';
const SHELL_CACHE = `almuslim-shell-${CACHE_VERSION}`;
const API_CACHE = `almuslim-api-${CACHE_VERSION}`;

// Keep the runtime cache bounded: API responses are keyed by URL (date, page,
// ayah, search query), so without a cap every lookup would stay forever.
const API_CACHE_LIMIT = 60;

// Only these hosts are treated as API traffic. A substring check such as
// `hostname.includes('api.')` also matches unrelated sites like myapi.example.com.
const API_HOSTS = ['api.alquran.cloud', 'api.aladhan.com'];

const STATIC_ASSETS = [
  './',
  './index.html',
  './css/style.css',
  './js/icons.js',
  './js/prayTimes.js',
  './js/cities.js',
  './js/azkarData.js',
  './js/surahsData.js',
  './js/app.js',
  './js/home.js',
  './js/quran.js',
  './js/azkar.js',
  './js/tasbih.js',
  './js/qibla.js',
  './js/live.js',
  './js/settings.js',
  './manifest.json'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(SHELL_CACHE)
      .then((cache) => cache.addAll(STATIC_ASSETS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  const keep = new Set([SHELL_CACHE, API_CACHE]);
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys
          .filter((key) => key.startsWith('almuslim-') && !keep.has(key))
          .map((key) => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

async function trimCache(cacheName, maxEntries) {
  const cache = await caches.open(cacheName);
  const keys = await cache.keys();
  // Cache.keys() returns entries in insertion order, so the oldest come first.
  for (let i = 0; i < keys.length - maxEntries; i++) {
    await cache.delete(keys[i]);
  }
}

async function networkFirst(request, cacheName, maxEntries) {
  const cache = await caches.open(cacheName);
  let response = null;

  try {
    response = await fetch(request);
    if (response && response.ok) {
      await cache.put(request, response.clone());
      if (maxEntries > 0) {
        await trimCache(cacheName, maxEntries);
      }
      return response;
    }
  } catch (error) {
    response = null;
  }

  const cached = await cache.match(request);
  if (cached) return cached;

  if (cacheName === SHELL_CACHE) {
    const shell = await cache.match('./index.html');
    if (shell) return shell;
  }

  return response || Response.error();
}

async function staleWhileRevalidate(request, cacheName) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request);

  const network = fetch(request)
    .then((response) => {
      if (response && response.ok) {
        return cache.put(request, response.clone()).then(() => response);
      }
      return response;
    })
    .catch(() => null);

  if (cached) return cached;

  const response = await network;
  return response || Response.error();
}

self.addEventListener('fetch', (event) => {
  const request = event.request;

  // The Cache API rejects non-GET requests, so mutating requests must pass through.
  if (request.method !== 'GET') return;

  const url = new URL(request.url);

  if (API_HOSTS.includes(url.hostname)) {
    event.respondWith(networkFirst(request, API_CACHE, API_CACHE_LIMIT));
    return;
  }

  // Leave third-party assets (fonts, CDNs) to the browser instead of caching them.
  if (url.origin !== self.location.origin) return;

  if (request.mode === 'navigate') {
    event.respondWith(networkFirst(request, SHELL_CACHE, 0));
    return;
  }

  // Same-origin scripts, styles and images are served from cache immediately and
  // refreshed in the background, so updates reach returning users on next load.
  event.respondWith(staleWhileRevalidate(request, SHELL_CACHE));
});
