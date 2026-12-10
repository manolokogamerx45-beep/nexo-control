// App shell de NEXO: enrutador por hash (compatible con GitHub Pages en subcarpeta),
// barra de navegación y contenedor de vistas.
import { registerServiceWorker } from './sw-register.js';
import { watchInstall } from './install.js';
const view = document.getElementById('view');
const routes = [];

export function route(pattern, render, tab) { routes.push({ pattern, render, tab }); }

export function toast(message) {
  const el = document.getElementById('toast');
  el.textContent = message; el.classList.add('show');
  clearTimeout(toast.timer); toast.timer = setTimeout(() => el.classList.remove('show'), 3200);
}

export const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function parse() {
  const raw = decodeURIComponent(location.hash.replace(/^#/, '') || '/');
  const [path, search = ''] = raw.split('?');
  return { path, query: new URLSearchParams(search) };
}

async function render() {
  const { path, query } = parse();
  const match = routes.map(r => ({ r, m: r.pattern.exec(path) })).find(x => x.m) || { r: routes[0], m: [] };
  document.querySelectorAll('.tabbar a').forEach(a => a.classList.toggle('active', a.dataset.tab === match.r.tab));
  view.innerHTML = '<p class="skeleton">Cargando…</p>';
  try { await match.r.render(view, match.m.slice(1), query); }
  catch (error) { view.innerHTML = `<div class="error">${esc(error.message || 'No se pudo abrir esta vista.')}</div>`; }
  view.focus({ preventScroll: true });
}

route(/^\/?$/, (...a) => import('./home.js').then(m => m.home(...a)), 'home');
route(/^\/inventario$/, (...a) => import('./inventario.js').then(m => m.inventario(...a)), 'inventario');
route(/^\/articulo\/([^/]+)$/, (...a) => import('./ficha.js').then(m => m.ficha(...a)), 'inventario');
route(/^\/salida$/, (...a) => import('./salida.js').then(m => m.salida(...a)), 'salida');

function network() {
  const net = document.getElementById('net');
  net.textContent = navigator.onLine ? 'En línea' : 'Sin conexión';
  net.classList.toggle('off', !navigator.onLine);
}
addEventListener('online', network); addEventListener('offline', network);
// Respaldo de Background Sync: al volver la conexión se intenta enviar la cola desde la página.
addEventListener('online', () => import('./salida.js').then(m => m.requestSync()));
addEventListener('hashchange', render);
watchInstall();
network();
registerServiceWorker().catch(() => toast('No se pudo activar el modo sin conexión.'));
// Splash (C6): se muestra al abrir, con el mismo color de fondo que el manifiesto, hasta que la primera vista está lista.
const splash = document.getElementById('splash'), shown = Date.now();
render().finally(() => setTimeout(() => { splash.classList.add('done'); splash.setAttribute('aria-hidden', 'true'); }, Math.max(0, 900 - (Date.now() - shown))));
