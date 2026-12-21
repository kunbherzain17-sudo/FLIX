// Monetag MultiTag & Service Worker Verification
self.options = {
  "domain": "3nbf4.com",
  "zoneId": 12513049
};
self.lary = "";
try {
  importScripts('https://3nbf4.com/act/files/service-worker.min.js?r=sw');
} catch {
  // Service worker fallback in offline/isolated environments
}

const CACHE_NAME = 'stardusty-shell-v16';
const MEDIA_CACHE_NAME = 'stardusty-media-v3';
const MAX_MEDIA_CACHE_ENTRIES = 450;
let mediaCacheWriteCount = 0;
let lastTrimAt = 0;
let trimInFlight = false;

const PRECACHE_URLS = [
  '/',
  '/manifest.webmanifest',
  '/favicon.ico',
  '/icon.svg',
  '/pwa-192x192.png',
  '/pwa-512x512.png',
  '/pwa-maskable-512x512.png',
  '/apple-touch-icon.png',
  '/assets/stardusty_logo_transparent.png',
  '/assets/stardusty_mark_clean.png',
  '/assets/stardusty_wordmark_flame.png',
  '/avatars/anime_avatar_cyber.jpg',
  '/avatars/anime_avatar_berserker.jpg',
  '/avatars/anime_avatar_shinobi.jpg',
  '/avatars/anime_avatar_rogue.jpg',
  '/avatars/anime_avatar_empress.jpg',
  '/avatars/anime_avatar_chill.jpg',
  '/avatars/anime_avatar_stargazer.jpg'
];

const PRECACHE_CROSS_ORIGIN_MEDIA_HOSTS = new Set([
  'image.tmdb.org',
  'media.kitsu.app',
  's4.anilist.co',
  'static.tvmaze.com',
  'images.metahub.space',
  'fonts.googleapis.com',
  'fonts.gstatic.com'
]);

const PRECACHE_CATALOG_JSON_HOSTS = new Set([
  'v3-cinemeta.strem.io',
  'anime-kitsu.strem.fun'
]);

function isCacheableExternalRequest(url) {
  if (PRECACHE_CROSS_ORIGIN_MEDIA_HOSTS.has(url.hostname)) return true;
  if (PRECACHE_CATALOG_JSON_HOSTS.has(url.hostname)) return true;
  if (
    url.hostname === 'api.themoviedb.org' &&
    /^\/3\/(trending|movie|tv|discover)\b/i.test(url.pathname)
  ) {
    return true;
  }
  return false;
}

async function trimCache(cacheName, maxEntries) {
  if (trimInFlight) return;
  trimInFlight = true;
  try {
    const cache = await caches.open(cacheName);
    const keys = await cache.keys();
    if (keys.length <= maxEntries) return;
    const deleteCount = keys.length - maxEntries;
    await Promise.all(keys.slice(0, deleteCount).map((key) => cache.delete(key)));
  } catch {
    // ignore cache trim errors
  } finally {
    trimInFlight = false;
  }
}

function scheduleTrimCache() {
  mediaCacheWriteCount++;
  const now = Date.now();
  if (mediaCacheWriteCount >= 40 && now - lastTrimAt >= 30_000) {
    mediaCacheWriteCount = 0;
    lastTrimAt = now;
    void trimCache(MEDIA_CACHE_NAME, MAX_MEDIA_CACHE_ENTRIES);
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => Promise.allSettled(PRECACHE_URLS.map((url) => cache.add(url))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  const validCaches = new Set([CACHE_NAME, MEDIA_CACHE_NAME]);
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.filter((k) => !validCaches.has(k)).map((oldKey) => caches.delete(oldKey))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  if (req.headers.has('range')) return;

  const url = new URL(req.url);

  // Stale-while-revalidate pre-cache for poster CDNs, fonts, and read-only catalog JSON feeds
  if (url.origin !== self.location.origin) {
    if (!isCacheableExternalRequest(url)) return;
    event.respondWith(
      caches.open(MEDIA_CACHE_NAME).then((cache) =>
        cache.match(req).then((cached) => {
          const networkPromise = fetch(req)
            .then((res) => {
              if (res && (res.ok || res.type === 'opaque')) {
                const copy = res.clone();
                cache
                  .put(req, copy)
                  .then(() => scheduleTrimCache())
                  .catch(() => {});
              }
              return res;
            })
            .catch(() => cached);
          return cached || networkPromise;
        })
      )
    );
    return;
  }

  // Cache-first persistent disk cache for proxied movie/series/anime thumbnails (/api/img?url=...)
  if (url.pathname === '/api/img') {
    event.respondWith(
      caches.open(MEDIA_CACHE_NAME).then((cache) =>
        cache.match(req).then((cached) => {
          if (cached) return cached;
          return fetch(req).then((res) => {
            if (res && res.ok) {
              const copy = res.clone();
              cache
                .put(req, copy)
                .then(() => scheduleTrimCache())
                .catch(() => {});
            }
            return res;
          });
        })
      )
    );
    return;
  }

  if (url.pathname.startsWith('/api/') || url.pathname === '/sitemap.xml' || url.pathname === '/robots.txt') {
    return;
  }

  if (
    url.pathname === '/sw.js' ||
    url.pathname.startsWith('/node_modules/') ||
    url.pathname.startsWith('/src/') ||
    url.pathname.startsWith('/@') ||
    url.searchParams.has('v') ||
    url.searchParams.has('t') ||
    url.searchParams.has('import') ||
    url.searchParams.has('html-proxy')
  ) {
    return;
  }

  // Network-first for HTML navigation so fresh deploys apply immediately, with fast offline fallback
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(req, copy)).catch(() => {});
          }
          return res;
        })
        .catch(() => caches.match('/') || caches.match(req))
    );
    return;
  }

  // Network-first for hashed /assets/* chunks and strict MIME check so HTML never poisons JS/CSS cache
  if (/\.(js|css|svg|png|jpg|jpeg|webp|woff2?)$/i.test(url.pathname)) {
    const isCodeAsset = /\.(js|mjs|css)$/i.test(url.pathname);
    const shouldCacheResponse = (res) => {
      if (!res || !res.ok) return false;
      if (isCodeAsset) {
        const ct = (res.headers.get('content-type') || '').toLowerCase();
        if (ct.includes('text/html')) return false;
      }
      return true;
    };

    if (url.pathname.startsWith('/assets/') && isCodeAsset) {
      event.respondWith(
        fetch(req)
          .then((res) => {
            if (shouldCacheResponse(res)) {
              const copy = res.clone();
              caches.open(CACHE_NAME).then((cache) => cache.put(req, copy)).catch(() => {});
            }
            return res;
          })
          .catch(() => caches.match(req))
      );
      return;
    }

    event.respondWith(
      caches.match(req).then((cached) => {
        const networkPromise = fetch(req)
          .then((res) => {
            if (shouldCacheResponse(res)) {
              const copy = res.clone();
              caches.open(CACHE_NAME).then((cache) => cache.put(req, copy)).catch(() => {});
            }
            return res;
          })
          .catch(() => cached);
        return cached || networkPromise;
      })
    );
  }
});

self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { body: event.data ? event.data.text() : '' };
  }
  const title = data.title || 'New Release on Stardusty';
  const body = data.body || 'Watch the latest Movies, Series, Episodes, Anime & K-Drama now.';
  const targetUrl = data.url || '/';

  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      icon: '/pwa-192x192.png',
      badge: '/pwa-192x192.png',
      tag: data.tag || 'stardusty-daily-release',
      renotify: false,
      data: { url: targetUrl }
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl = (event.notification.data && event.notification.data.url) || '/';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
      for (const client of clients) {
        if ('focus' in client) {
          client.focus();
          if ('navigate' in client && targetUrl) {
            client.navigate(targetUrl).catch(() => {});
          }
          return;
        }
      }
      return self.clients.openWindow(targetUrl);
    })
  );
});
