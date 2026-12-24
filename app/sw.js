/*
 * Salah Times service worker — offline-first app shell.
 *
 * On install it caches index.html, the web manifest and every file listed in
 * assets/manifest.json (JS, CSS, fonts, images, licenses). Navigations are
 * network-first so a deployed update is picked up, falling back to the cached
 * shell when offline. Same-origin static requests are cache-first; runtime API
 * calls are left to the network.
 *
 * Bump CACHE_VERSION whenever index.html or assets change so clients refresh.
 */
'use strict';

const CACHE_VERSION = 'salah-times-v7';
const CORE = ['./index.html', './manifest.webmanifest'];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_VERSION);
    await Promise.all(CORE.map((url) => cache.add(url).catch(() => {})));
    try {
      const res = await fetch('./assets/manifest.json', { cache: 'no-cache' });
      if (res.ok) {
        const manifest = await res.json();
        await Promise.all((manifest.files || []).map((file) =>
          cache.add('./assets/' + file.path).catch(() => {})
        ));
      }
    } catch (_) { /* offline install: core shell is still cached */ }
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((key) => key !== CACHE_VERSION).map((key) => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // runtime APIs stay online

  if (req.mode === 'navigate') {
    event.respondWith((async () => {
      try {
        return await fetch(req);
      } catch (_) {
        return (await caches.match('./index.html')) ||
          (await caches.match('./')) ||
          new Response('Offline', { status: 503, headers: { 'Content-Type': 'text/plain' } });
      }
    })());
    return;
  }

  event.respondWith((async () => {
    const cached = await caches.match(req);
    if (cached) return cached;
    try {
      const res = await fetch(req);
      if (res && res.ok) {
        const cache = await caches.open(CACHE_VERSION);
        cache.put(req, res.clone());
      }
      return res;
    } catch (_) {
      return cached || new Response('Offline', { status: 503, headers: { 'Content-Type': 'text/plain' } });
    }
  })());
});
