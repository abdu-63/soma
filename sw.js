/* Soma — service worker : coquille applicative disponible hors ligne */
'use strict';

// Incrémenter CACHE_NAME à chaque modification de index.html, styles.css, app.js ou des illustrations.
const CACHE_NAME = 'soma-shell-v15';
// Préfixes des caches à purger à l’activation (dont l’ancien nom « fullbody »).
const CACHE_PREFIXES = ['fullbody-', 'soma-'];

const PRECACHE_FILES = [
  'index.html',
  'privacy.html',
  'mentions-legales.html',
  'styles.css?v=15',
  'app.js?v=20',
  'manifest.webmanifest',
  'favicon.ico',
  'favicon.svg',
  'icons/apple-touch-icon.png',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/icon-maskable-512.png',
  'assets/pompes.webp',
  'assets/tractions-pronation.webp',
  'assets/dips.webp',
  'assets/curl.webp',
  'assets/squat.webp',
  'assets/gainage.webp',
  'assets/pompes-diamant.webp',
  'assets/rowing-haltere.webp',
  'assets/elevations-laterales.webp',
  'assets/triceps.webp',
  'assets/crunch.webp',
  'assets/releves-jambes.webp',
  'assets/pompes-declinees.webp',
  'assets/crunch-lateral.webp',
  'assets/superman.webp',
  'assets/elevations-mollets.webp',
  'assets/rotation-russe.webp',
  'assets/oiseau-haltere.webp',
  'assets/souleve-terre-roumain.webp',
  'assets/curl-marteau.webp',
];

function scopeUrl(path) {
  return new URL(path, self.registration.scope).href;
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(
        PRECACHE_FILES.map((file) => new Request(scopeUrl(file), { cache: 'reload' }))
      ))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys
          .filter((key) => CACHE_PREFIXES.some((prefix) => key.startsWith(prefix)) && key !== CACHE_NAME)
          .map((key) => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Navigation : réseau d’abord pour récupérer la dernière version, cache en secours hors ligne.
  // Seules les navigations vers la coquille (racine / index.html) mettent à jour le cache
  // index.html : share.html, privacy.html et mentions-legales.html ne l’écrasent jamais.
  if (request.mode === 'navigate') {
    const pathname = url.pathname;
    const isShell = pathname === '/' || pathname.endsWith('/index.html');
    const isSharePage = pathname.endsWith('/share.html');
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response.ok && isShell) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(scopeUrl('index.html'), copy));
          }
          return response;
        })
        .catch(() => {
          if (isSharePage) {
            return new Response('Lien de partage indisponible hors ligne : ouvre Soma puis Programmes → Importer un programme partagé.', {
              status: 503,
              headers: { 'Content-Type': 'text/plain; charset=utf-8' },
            });
          }
          return caches.match(scopeUrl('index.html'))
            .then((cached) => cached || new Response('Application indisponible hors ligne.', {
              status: 503,
              headers: { 'Content-Type': 'text/plain; charset=utf-8' },
            }));
        })
    );
    return;
  }

  // Ressources statiques : cache d’abord (déjà précachées ou mises en cache au fil de l’eau).
  event.respondWith(
    caches.match(request).then((cached) => {
      if (cached) return cached;
      return fetch(request).then((response) => {
        if (response.ok && response.type === 'basic') {
          const copy = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
        }
        return response;
      });
    })
  );
});
