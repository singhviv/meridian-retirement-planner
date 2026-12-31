const CACHE_NAME = 'meridian-public-pwa-v11';

function scopeUrl(rel) {
  return new URL(rel, self.registration.scope).href;
}

self.addEventListener('install', (event) => {
  const coreAssets = [
    scopeUrl('./'),
    scopeUrl('./manifest.json?v=4'),
    scopeUrl('./favicon.svg?v=4'),
    scopeUrl('./favicon-64.png?v=4'),
    scopeUrl('./favicon-32.png?v=4'),
    scopeUrl('./favicon.ico?v=4'),
    scopeUrl('./apple-touch-icon.png?v=4'),
    scopeUrl('./icon-192.png?v=4'),
    scopeUrl('./icon-512.png?v=4'),
    scopeUrl('./tax-rules/index.json'),
  ];
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(coreAssets)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  const scopePath = new URL(self.registration.scope).pathname;
  if (!url.pathname.startsWith(scopePath)) return;

  // Never intercept range requests, large demo MP4 streams, or Firebase auth helper paths
  if (request.headers.has('range')) return;
  if (url.pathname.includes('/demos/') || url.pathname.includes('/__/auth/')) return;

  // Runtime tax-rule JSON packs: network-first so newly published IRS/CMS years load immediately online,
  // with seamless offline cache fallback.
  if (url.pathname.includes('/tax-rules/')) {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response.ok && response.type === 'basic') {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
          }
          return response;
        })
        .catch(() => caches.match(request))
    );
    return;
  }

  // HTML / navigation: network-first with cached app root fallback
  if (request.mode === 'navigate' || url.pathname === scopePath || url.pathname === `${scopePath}index.html`) {
    event.respondWith(
      fetch(request, { cache: 'no-cache' })
        .then((response) => {
          if (response.ok && response.type === 'basic') {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(scopeUrl('./'), copy));
          }
          return response;
        })
        .catch(() => caches.match(scopeUrl('./')) || caches.match(scopeUrl('./index.html')))
    );
    return;
  }

  // Static app bundles/icons: stale-while-revalidate
  if (url.pathname.includes('/assets/') || /\.(?:png|svg|css|js|webmanifest|json)$/i.test(url.pathname)) {
    event.respondWith(
      caches.match(request).then((cached) => {
        const networkFetch = fetch(request)
          .then((response) => {
            if (response.ok && response.type === 'basic') {
              const copy = response.clone();
              caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
            }
            return response;
          })
          .catch(() => cached);
        return cached || networkFetch;
      })
    );
  }
});
