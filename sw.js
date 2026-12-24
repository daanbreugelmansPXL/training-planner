// bump CACHE_VERSION on every release
const CACHE_VERSION = 'training-planner-v4-phase3';
const CACHE_NAME = CACHE_VERSION;

const APP_SHELL_ASSETS = [
  './',
  './index.html',
  './styles.css',
  './i18n.js',
  './storage.js',
  './program-schema.js',
  './adaptive-engine.js',
  './workout-engine.js',
  './program-ui.js',
  './today-ui.js',
  './workout-ui.js',
  './app.js',
  './manifest.webmanifest',
  './data/examples/full-body-3x.json',
  './data/examples/upper-lower-4x.json',
  './data/examples/ppl-6x.json',
  './data/examples/running-3x.json',
  './data/examples/hybrid-4x.json',
  './data/examples/muay-thai-sc-8w.json',
  './icons/apple-touch-icon.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable.png',
  './icons/icon.svg'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      return Promise.all(
        APP_SHELL_ASSETS.map(async (url) => {
          const response = await fetch(new Request(url, { cache: 'reload' }));
          if (!response.ok) {
            throw new Error(`Failed to fetch ${url} during SW install: ${response.status}`);
          }
          return cache.put(url, response);
        })
      );
    }).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => {
      return Promise.all(
        keys.map((key) => {
          if (key !== CACHE_NAME) {
            return caches.delete(key);
          }
        })
      );
    }).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;

  const url = new URL(event.request.url);
  const isIcon = url.pathname.includes('/icons/') || url.pathname.endsWith('.png') || url.pathname.endsWith('.svg');

  if (isIcon) {
    // Cache-first for icons
    event.respondWith(
      caches.match(event.request).then((cachedResponse) => {
        if (cachedResponse) {
          return cachedResponse;
        }
        return fetch(event.request).then((networkResponse) => {
          if (networkResponse && networkResponse.status === 200) {
            const responseToCache = networkResponse.clone();
            caches.open(CACHE_NAME).then((cache) => {
              cache.put(event.request, responseToCache);
            });
          }
          return networkResponse;
        });
      })
    );
  } else {
    // Network-first for app shell assets and navigation
    event.respondWith(
      fetch(event.request).then((networkResponse) => {
        if (networkResponse && networkResponse.status === 200) {
          const responseToCache = networkResponse.clone();
          caches.open(CACHE_NAME).then((cache) => {
            cache.put(event.request, responseToCache);
          });
        }
        return networkResponse;
      }).catch(() => {
        return caches.match(event.request).then((cachedResponse) => {
          if (cachedResponse) {
            return cachedResponse;
          }
          if (event.request.mode === 'navigate') {
            return caches.match('./index.html');
          }
        });
      })
    );
  }
});
