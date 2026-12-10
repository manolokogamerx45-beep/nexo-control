// Service worker de NEXO PWA.
'use strict';
importScripts('config.js', 'js/store.js', 'js/outbox-sync.js');
// Cambia VERSION (y config.js → version) en cada publicación: así el navegador detecta el SW nuevo
// y la caché de estáticos se renueva. La prueba automática comprueba que ambos coincidan.
const VERSION = '1.1.0';
const STATIC_CACHE = 'nexo-static-' + VERSION;
// Los datos no dependen de la versión del código: se conservan al actualizar y se borran al cerrar sesión.
const DATA_CACHE = 'nexo-data';
const API = self.NEXO_CONFIG.apiBase ? new URL(self.NEXO_CONFIG.apiBase).origin : null;
// App shell: todo lo necesario para abrir NEXO sin red. Rutas relativas al scope (GitHub Pages /nexo-control/).
const SHELL = ['./', 'index.html', 'offline.html', 'styles.css', 'config.js', 'manifest.webmanifest',
  'js/app.js', 'js/sw-register.js', 'js/api.js', 'js/install.js', 'js/store.js', 'js/prefs.js', 'js/outbox-sync.js', 'js/salida.js', 'js/push.js', 'js/scanner.js', 'js/home.js', 'js/inventario.js', 'js/ficha.js', 'js/ficha-render.js', 'demo-data.json', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png', 'icons/apple-touch-icon.png'];

self.addEventListener('install', event => {
  event.waitUntil(caches.open(STATIC_CACHE).then(cache => cache.addAll(SHELL)));
});

self.addEventListener('activate', event => {
  event.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k.startsWith('nexo-static-') && k !== STATIC_CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

// ---- Estrategias de caché (C4) ----
// Cache First: estáticos versionados del shell. Cambian solo con una versión nueva del SW.
async function cacheFirst(request) {
  const hit = await caches.match(request, { ignoreSearch: true });
  if (hit) return hit;
  const response = await fetch(request);
  if (response.ok) (await caches.open(STATIC_CACHE)).put(request, response.clone());
  return response;
}
// Network First: datos que deben estar al día (inventario). Sin red o tras 5 s se usa la copia.
async function networkFirst(request, key = request) {
  const cache = await caches.open(DATA_CACHE);
  try {
    const response = await Promise.race([fetch(request), new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 5000))]);
    if (response.ok) await cache.put(key, response.clone());
    return response;
  } catch (error) {
    const hit = (await cache.match(key)) || (await caches.match(request, { ignoreSearch: true }));
    if (hit) return withHeader(hit, 'X-Nexo-Cache', 'network-first-fallback');
    throw error;
  }
}
// Stale-While-Revalidate: fichas SSR. Responde al instante con la copia y la renueva en segundo plano.
async function staleWhileRevalidate(event) {
  const cache = await caches.open(DATA_CACHE);
  const hit = await cache.match(event.request);
  const refresh = fetch(event.request).then(async response => {
    if (response.ok) await cache.put(event.request, response.clone());
    return response;
  });
  if (hit) { event.waitUntil(refresh.catch(() => {})); return withHeader(hit, 'X-Nexo-Cache', 'stale-while-revalidate'); }
  return refresh;
}
async function withHeader(response, name, value) {
  const headers = new Headers(response.headers); headers.set(name, value);
  return new Response(await response.blob(), { status: response.status, statusText: response.statusText, headers });
}

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return; // POST/PATCH nunca se guardan en caché.
  const url = new URL(request.url);
  // La API puede estar en otro origen (GitHub Pages → Vercel) o en el mismo (Vercel /pwa/): se distingue por la ruta.
  if (API && url.origin === API && url.pathname.startsWith('/api/')) {
    if (url.pathname === '/api/pwa/v1/inventario') event.respondWith(networkFirst(request));
    else if (url.pathname.startsWith('/api/pwa/v1/articulo/')) {
      // «Actualizar existencias» pide ?fresh=1: va a la red y renueva la copia de la ficha.
      if (url.searchParams.has('fresh')) event.respondWith(networkFirst(request, url.origin + url.pathname));
      else event.respondWith(staleWhileRevalidate(event));
    }
    return; // sesión, push y demás: solo red.
  }
  if (url.origin !== self.location.origin) return;
  if (request.mode === 'navigate') {
    event.respondWith(fetch(request).catch(async () => (await caches.match('index.html')) || caches.match('offline.html')));
    return;
  }
  if (url.pathname.endsWith('/demo-data.json')) { event.respondWith(networkFirst(request)); return; }
  event.respondWith(cacheFirst(request));
});

// ---- Background Sync (C8) ----
self.addEventListener('sync', event => {
  if (event.tag === self.NexoSync.TAG) event.waitUntil(self.NexoSync.flush());
});

// ---- Actualización (C9) ----
// El SW nuevo espera hasta que el usuario pulsa «Actualizar» en el aviso.
self.addEventListener('message', event => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
  if (event.data && event.data.type === 'VERSION') event.ports[0]?.postMessage(VERSION);
});

// ---- Notificaciones push (C10) ----
self.addEventListener('push', event => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch { data = { body: event.data && event.data.text() }; }
  event.waitUntil(self.registration.showNotification(data.title || 'NEXO', {
    body: data.body || 'Tienes un aviso nuevo de inventario.',
    icon: 'icons/icon-192.png', badge: 'icons/icon-192.png', tag: data.tag || 'nexo', renotify: true,
    data: { url: data.url || '#/' }
  }));
});
self.addEventListener('notificationclick', event => {
  event.notification.close();
  const target = new URL('./' + (event.notification.data?.url || '#/'), self.registration.scope).href;
  event.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
    const open = list.find(c => c.url.startsWith(self.registration.scope));
    if (open) return open.navigate(target).then(c => (c || open).focus());
    return self.clients.openWindow(target);
  }));
});
