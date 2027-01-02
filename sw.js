// A cache holds the files of one release, and its name follows from them. Each address stands here
// as the page asks for it, with its query. After a change of this list or of a file in it, run
// "npm run cache". A unit test refuses a stale name.
const CACHE_PREFIX = 'sudoku-instant-';
const CACHE_NAME = `${CACHE_PREFIX}f16722b3dccfe637`;
const APP_SHELL = [
  './',
  './index.html',
  './src/styles.css?v=2',
  './src/professional.css?v=2',
  './src/app.js?v=2',
  './src/i18n.js',
  './src/puzzles.js',
  './src/locales/en.json',
  './src/locales/es.json',
  './src/locales/zh-Hans.json',
  './src/locales/ar.json',
  './src/locales/de.json',
  './src/locales/hi.json',
  './src/locales/th.json',
  './src/locales/pl.json',
  './src/locales/fr.json',
  './src/locales/ru.json',
  './src/locales/ja.json',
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
