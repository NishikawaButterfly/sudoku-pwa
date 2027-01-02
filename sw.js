// A cache holds the files of one release, and its name follows from them. After a change of this
// list or of a file in it, run "npm run cache". A unit test refuses a stale name.
const CACHE_PREFIX = 'sudoku-instant-';
const CACHE_NAME = `${CACHE_PREFIX}a8da7ce6ed69ec73`;
const APP_SHELL = [
  './',
  './index.html',
  './src/styles.css',
  './src/professional.css',
  './src/app.js',
  './src/puzzles.js',
  './manifest.webmanifest',
  './assets/icons/icon-192.png',
  './assets/icons/icon-512.png',
  './assets/screenshots/gameplay.png',
];

// The new worker waits until every page of the former one is closed: no skipWaiting here.
// The files come from the site, because the browser may still keep those of the former release.
self.addEventListener('install', (event) => {
  const files = APP_SHELL.map((file) => new Request(file, { cache: 'reload' }));
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(files)));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys
          .filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME)
          .map((key) => caches.delete(key)),
      ))
      .then(() => self.clients.claim()),
  );
});

// The page may be opened with a query string, such as ?source=pwa.
// A file from the network is not stored, because it may belong to another release.
async function respond(request) {
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(request, { ignoreSearch: request.mode === 'navigate' });
  return cached ?? fetch(request);
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  event.respondWith(respond(request));
});
