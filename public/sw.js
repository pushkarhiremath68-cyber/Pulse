const CACHE_NAME = 'pulse-music-v5.4.0';
const STATIC_ASSETS = [
  './',
  './index.html',
  './manifest.json',
  './pulse-logo.png',
  './pulse-logo.svg',
  './favicon.ico',
  './apple-touch-icon.png',
  './icons/icon-180.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon.ico',
  './avatars/avatar-dj.svg',
  './avatars/avatar-vinyl.svg',
  './avatars/avatar-equalizer.svg',
  './avatars/avatar-synthwave.svg',
  './avatars/avatar-lofi.svg',
  './avatars/avatar-rock.svg',
  './vendor/fontawesome/css/all.min.css',
  './vendor/fontawesome/webfonts/fa-solid-900.woff2',
  './vendor/fontawesome/webfonts/fa-regular-400.woff2',
  './vendor/fontawesome/webfonts/fa-brands-400.woff2'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      return Promise.allSettled(
        STATIC_ASSETS.map((asset) =>
          cache.add(asset).catch((err) => {
            console.warn('[Pulse SW] Non-blocking cache warning:', asset, err);
          })
        )
      );
    })
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => {
      return Promise.all(
        keys.map((key) => {
          if (key !== CACHE_NAME) {
            console.log('[Pulse SW] Purging old cache:', key);
            return caches.delete(key);
          }
        })
      );
    })
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);

  // Strictly only cache local same-origin static assets; never intercept external requests or Firebase/Google auth
  if (url.origin !== self.location.origin) {
    return;
  }

  // Do not intercept auth handlers, internal API endpoints, or the service worker script itself
  if (
    url.pathname.startsWith('/api/') ||
    url.pathname.startsWith('/__/auth/') ||
    url.pathname.includes('googleapis') ||
    url.pathname.includes('google.com') ||
    url.pathname.endsWith('/sw.js')
  ) {
    return;
  }

  // Network-First for navigation, HTML, JS scripts, and manifest (Guarantees fresh code & PWA metadata)
  if (
    event.request.mode === 'navigate' ||
    event.request.destination === 'document' ||
    url.pathname.endsWith('.html') ||
    url.pathname.endsWith('.js') ||
    url.pathname.endsWith('/manifest.json')
  ) {
    event.respondWith(
      fetch(event.request)
        .then((networkResponse) => {
          if (networkResponse && networkResponse.status === 200) {
            const resClone = networkResponse.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(event.request, resClone));
          }
          return networkResponse;
        })
        .catch(() =>
          caches.match(event.request, { ignoreSearch: true }).then((match) => {
            if (match) return match;
            if (event.request.mode === 'navigate' || event.request.destination === 'document') {
              return caches.match('./index.html', { ignoreSearch: true });
            }
            return undefined;
          })
        )
    );
    return;
  }

  // Cache-first for images, fonts, and static media
  event.respondWith(
    caches.match(event.request).then((cachedResponse) => {
      if (cachedResponse) {
        return cachedResponse;
      }
      return fetch(event.request).then((networkResponse) => {
        if (!networkResponse || networkResponse.status !== 200) {
          return networkResponse;
        }
        const responseToCache = networkResponse.clone();
        caches.open(CACHE_NAME).then((cache) => cache.put(event.request, responseToCache));
        return networkResponse;
      });
    })
  );
});
