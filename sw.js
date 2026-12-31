/* Soma — service worker : coquille applicative disponible hors ligne */
'use strict';

// Incrémenter CACHE_NAME à chaque modification de index.html, styles.css, app.js ou des illustrations.
const CACHE_NAME = 'soma-shell-v19';
// Préfixes des caches à purger à l’activation (dont l’ancien nom « fullbody »).
const CACHE_PREFIXES = ['fullbody-', 'soma-'];

const PRECACHE_FILES = [
  'index.html',
  'privacy.html',
  'mentions-legales.html',
  'styles.css?v=17',
  'app.js?v=24',
  'manifest.webmanifest',
  'favicon.ico',
  'favicon.svg',
  'icons/apple-touch-icon.png',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/icon-maskable-512.png',
  'assets/archer-push-ups-peak.webp',
  'assets/archer-push-ups-start.webp',
  'assets/barbell-row-peak.webp',
  'assets/barbell-row-start.webp',
  'assets/barbell-squat-peak.webp',
  'assets/barbell-squat-start.webp',
  'assets/bench-press-peak.webp',
  'assets/bench-press-start.webp',
  'assets/cable-crunch-peak.webp',
  'assets/cable-crunch-start.webp',
  'assets/cable-curl-peak.webp',
  'assets/cable-curl-start.webp',
  'assets/cable-fly-peak.webp',
  'assets/cable-fly-start.webp',
  'assets/cable-lateral-raise-peak.webp',
  'assets/cable-lateral-raise-start.webp',
  'assets/chest-supported-db-row-peak.webp',
  'assets/chest-supported-db-row-start.webp',
  'assets/close-grip-bench-press-peak.webp',
  'assets/close-grip-bench-press-start.webp',
  'assets/close-grip-lat-pulldown-peak.webp',
  'assets/close-grip-lat-pulldown-start.webp',
  'assets/crunch.webp',
  'assets/curl-marteau.webp',
  'assets/curl.webp',
  'assets/db-bench-press-peak.webp',
  'assets/db-bench-press-start.webp',
  'assets/dead-hang-main.webp',
  'assets/deadlift-peak.webp',
  'assets/deadlift-start.webp',
  'assets/developpe-epaules-halteres.webp',
  'assets/dips.webp',
  'assets/elevations-laterales.webp',
  'assets/ez-bar-curl-peak.webp',
  'assets/ez-bar-curl-start.webp',
  'assets/face-pull-peak.webp',
  'assets/face-pull-start.webp',
  'assets/hack-squat-peak.webp',
  'assets/hack-squat-start.webp',
  'assets/hanging-knee-raise-peak.webp',
  'assets/hanging-knee-raise-start.webp',
  'assets/hip-thrust.webp',
  'assets/hollow-body-hold-main.webp',
  'assets/incline-bench-press-peak.webp',
  'assets/incline-bench-press-start.webp',
  'assets/incline-db-curl-peak.webp',
  'assets/incline-db-curl-start.webp',
  'assets/incline-db-press-peak.webp',
  'assets/incline-db-press-start.webp',
  'assets/lat-pulldown-peak.webp',
  'assets/lat-pulldown-start.webp',
  'assets/leg-curl-peak.webp',
  'assets/leg-curl-start.webp',
  'assets/leg-extension-peak.webp',
  'assets/leg-extension-start.webp',
  'assets/leg-press-peak.webp',
  'assets/leg-press-start.webp',
  'assets/machine-calf-raise-peak.webp',
  'assets/machine-calf-raise-start.webp',
  'assets/machine-high-row.webp',
  'assets/machine-reverse-fly-peak.webp',
  'assets/machine-reverse-fly-start.webp',
  'assets/machine-reverse-hyperextension.webp',
  'assets/machine-seated-crunch.webp',
  'assets/machine-seated-hip-abduction.webp',
  'assets/machine-shoulder-press-peak.webp',
  'assets/machine-shoulder-press-start.webp',
  'assets/negative-pull-ups-peak.webp',
  'assets/negative-pull-ups-start.webp',
  'assets/oiseau-haltere.webp',
  'assets/pike-push-ups-peak.webp',
  'assets/pike-push-ups-start.webp',
  'assets/pompes-diamant.webp',
  'assets/pompes-inclinees.webp',
  'assets/pompes.webp',
  'assets/releves-jambes.webp',
  'assets/romanian-deadlift-peak.webp',
  'assets/romanian-deadlift-start.webp',
  'assets/rotation-russe.webp',
  'assets/rowing-haltere.webp',
  'assets/scapular-pull-ups-peak.webp',
  'assets/scapular-pull-ups-start.webp',
  'assets/seated-cable-row-peak.webp',
  'assets/seated-cable-row-start.webp',
  'assets/seated-calf-raise-peak.webp',
  'assets/seated-calf-raise-start.webp',
  'assets/seated-leg-curl-peak.webp',
  'assets/seated-leg-curl-start.webp',
  'assets/side-plank-main.webp',
  'assets/single-arm-db-row-peak.webp',
  'assets/single-arm-db-row-start.webp',
  'assets/straight-arm-pulldown-peak.webp',
  'assets/straight-arm-pulldown-start.webp',
  'assets/superman.webp',
  'assets/tractions-pronation.webp',
  'assets/tricep-pushdown-peak.webp',
  'assets/tricep-pushdown-start.webp',
  'assets/triceps.webp',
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
