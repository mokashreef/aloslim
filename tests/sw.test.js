'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const ORIGIN = 'https://mokashreef.github.io';
const SW_URL = `${ORIGIN}/aloslim/sw.js`;

function normalize(input) {
  if (typeof input === 'string') return new URL(input, `${ORIGIN}/aloslim/`).href;
  return input.url;
}

function createCaches() {
  const store = new Map();

  function bucket(name) {
    if (!store.has(name)) store.set(name, new Map());
    const entries = store.get(name);
    return {
      async addAll(urls) {
        for (const url of urls) {
          entries.set(normalize(url), new Response(`asset:${url}`, { status: 200 }));
        }
      },
      async match(request) {
        return entries.get(normalize(request));
      },
      async put(request, response) {
        entries.set(normalize(request), response);
      },
      async keys() {
        return [...entries.keys()].map((url) => new Request(url));
      },
      async delete(request) {
        return entries.delete(normalize(request));
      }
    };
  }

  return {
    async open(name) {
      return bucket(name);
    },
    async keys() {
      return [...store.keys()];
    },
    async delete(name) {
      return store.delete(name);
    },
    _store: store
  };
}

function loadServiceWorker({ caches, fetchImpl }) {
  const listeners = new Map();
  const self = {
    location: { origin: ORIGIN, href: SW_URL },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    skipWaiting: async () => {},
    clients: { claim: async () => {} }
  };

  const context = {
    self,
    caches,
    fetch: fetchImpl,
    URL,
    Response,
    Request,
    Headers,
    console
  };
  context.globalThis = context;

  const source = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
  // Expose the top-level constants for assertions without changing sw.js.
  const exposed = source +
    '\n;globalThis.__sw = { CACHE_VERSION, SHELL_CACHE, API_CACHE, API_CACHE_LIMIT, API_HOSTS, STATIC_ASSETS };';
  vm.runInNewContext(exposed, context, { filename: 'sw.js' });

  async function dispatchLifecycle(type) {
    const pending = [];
    for (const fn of listeners.get(type) || []) {
      fn({ waitUntil: (promise) => pending.push(promise) });
    }
    await Promise.all(pending);
  }

  async function dispatchFetch(request) {
    let responded = null;
    const event = {
      request,
      respondWith(promise) {
        responded = promise;
      }
    };
    for (const fn of listeners.get('fetch') || []) fn(event);
    if (responded === null) return null;
    return responded;
  }

  return {
    sw: context.__sw,
    install: () => dispatchLifecycle('install'),
    activate: () => dispatchLifecycle('activate'),
    fetch: dispatchFetch
  };
}

test('install precaches every local asset referenced by index.html', async () => {
  const caches = createCaches();
  const sw = loadServiceWorker({ caches, fetchImpl: async () => new Response('') });
  await sw.install();

  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const referenced = new Set();
  for (const match of html.matchAll(/<script[^>]+src="([^"]+)"/g)) referenced.add(match[1]);
  for (const match of html.matchAll(/<link[^>]+rel="(?:stylesheet|manifest)"[^>]+href="([^"]+)"/g)) {
    referenced.add(match[1]);
  }
  assert.ok(referenced.size > 0, 'index.html should reference local assets');

  for (const asset of referenced) {
    assert.ok(
      sw.sw.STATIC_ASSETS.includes(`./${asset}`),
      `${asset} is referenced by index.html but missing from STATIC_ASSETS`
    );
  }
});

test('activate removes caches from older service worker versions', async () => {
  const caches = createCaches();
  await caches.open('almuslim-v3');
  await caches.open('almuslim-api-v3');
  // Caches are origin-scoped: another project on mokashreef.github.io may own this one.
  await caches.open('other-project-shell');

  const sw = loadServiceWorker({ caches, fetchImpl: async () => new Response('') });
  await sw.install();
  await caches.open(sw.sw.API_CACHE);
  await sw.activate();

  const remaining = await caches.keys();
  assert.deepEqual(remaining.sort(), [sw.sw.API_CACHE, sw.sw.SHELL_CACHE, 'other-project-shell'].sort());
});

test('non-GET requests are never intercepted', async () => {
  const caches = createCaches();
  const sw = loadServiceWorker({ caches, fetchImpl: async () => new Response('ok') });

  const result = await sw.fetch(new Request(`${ORIGIN}/aloslim/`, { method: 'POST', body: 'x' }));
  assert.equal(result, null);
});

test('third-party non-API requests are left to the browser', async () => {
  const caches = createCaches();
  const sw = loadServiceWorker({ caches, fetchImpl: async () => new Response('font') });

  const result = await sw.fetch(new Request('https://fonts.gstatic.com/some-font.woff2'));
  assert.equal(result, null);

  const lookalike = await sw.fetch(new Request('https://myapi.example.com/data'));
  assert.equal(lookalike, null);
});

test('API responses are network-first and capped in the cache', async () => {
  let calls = 0;
  const caches = createCaches();
  const sw = loadServiceWorker({
    caches,
    fetchImpl: async () => {
      calls++;
      return new Response(`response-${calls}`, { status: 200 });
    }
  });

  const limit = sw.sw.API_CACHE_LIMIT;
  for (let i = 0; i < limit + 5; i++) {
    const request = new Request(`https://api.alquran.cloud/v1/page/${i}/quran-uthmani`);
    const response = await sw.fetch(request);
    assert.equal(await response.text(), `response-${calls}`);
  }

  const cached = await caches.open(sw.sw.API_CACHE);
  assert.equal((await cached.keys()).length, limit);
});

test('API falls back to the cached response when offline', async () => {
  const caches = createCaches();
  let online = true;
  const sw = loadServiceWorker({
    caches,
    fetchImpl: async () => {
      if (!online) throw new TypeError('offline');
      return new Response('{"code":200}', { status: 200 });
    }
  });

  const request = new Request('https://api.aladhan.com/v1/timings/19-12-2026?latitude=21.4&longitude=39.8');
  const first = await sw.fetch(request);
  assert.equal(await first.text(), '{"code":200}');

  online = false;
  const second = await sw.fetch(request);
  assert.equal(await second.text(), '{"code":200}');
});

test('same-origin assets are served from cache and refreshed in the background', async () => {
  const caches = createCaches();
  const sw = loadServiceWorker({ caches, fetchImpl: async () => new Response('old', { status: 200 }) });
  await sw.install();

  const url = `${ORIGIN}/aloslim/js/app.js`;
  const asset = await caches.open(sw.sw.SHELL_CACHE);
  await asset.put(new Request(url), new Response('v1', { status: 200 }));

  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  const networkImpl = () => gate.then(() => new Response('v2', { status: 200 }));

  const refreshed = loadServiceWorker({ caches, fetchImpl: networkImpl });
  const served = await refreshed.fetch(new Request(url));
  assert.equal(await served.text(), 'v1', 'cached copy is served immediately');

  release();
  await new Promise((resolve) => setImmediate(resolve));
  await new Promise((resolve) => setImmediate(resolve));

  const updated = await asset.match(new Request(url));
  assert.equal(await updated.text(), 'v2', 'network copy updates the cache');
});

test('navigation falls back to the cached shell when offline', async () => {
  const caches = createCaches();
  const sw = loadServiceWorker({
    caches,
    fetchImpl: async () => {
      throw new TypeError('offline');
    }
  });
  await sw.install();

  const navigation = { url: `${ORIGIN}/aloslim/`, method: 'GET', mode: 'navigate' };
  const response = await sw.fetch(navigation);
  assert.equal(response.status, 200);
  assert.equal(await response.text(), 'asset:./');
});
