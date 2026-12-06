// Service worker de NEXO PWA.
'use strict';
const VERSION = 'v1';
const STATIC_CACHE = 'nexo-static-' + VERSION;
// App shell: todo lo necesario para abrir NEXO sin red. Rutas relativas al scope (GitHub Pages /nexo-control/).
const SHELL = ['./', 'index.html', 'offline.html', 'styles.css', 'config.js', 'manifest.webmanifest',
  'js/app.js', 'js/sw-register.js', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png', 'icons/apple-touch-icon.png'];

self.addEventListener('install', event => {
  event.waitUntil(caches.open(STATIC_CACHE).then(cache => cache.addAll(SHELL)));
});

self.addEventListener('activate', event => {
  event.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k.startsWith('nexo-') && k !== STATIC_CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (request.mode === 'navigate') {
    event.respondWith(fetch(request).catch(async () => (await caches.match('index.html')) || caches.match('offline.html')));
    return;
  }
  event.respondWith(caches.match(request).then(hit => hit || fetch(request)));
});
