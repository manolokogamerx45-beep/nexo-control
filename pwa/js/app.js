// App shell de NEXO: enrutador por hash (compatible con GitHub Pages en subcarpeta),
// barra de navegación y contenedor de vistas.
import { registerServiceWorker } from './sw-register.js';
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

route(/^\/?$/, async root => { root.innerHTML = '<h1>NEXO</h1><p class="lead">Control de inventario.</p>'; }, 'home');
route(/^\/inventario$/, async root => { root.innerHTML = '<h1>Inventario</h1>'; }, 'inventario');
route(/^\/articulo\/([^/]+)$/, async (root, [sku]) => { root.innerHTML = `<h1>${esc(sku)}</h1>`; }, 'inventario');
route(/^\/salida$/, async root => { root.innerHTML = '<h1>Registrar salida PEPS</h1>'; }, 'salida');

function network() {
  const net = document.getElementById('net');
  net.textContent = navigator.onLine ? 'En línea' : 'Sin conexión';
  net.classList.toggle('off', !navigator.onLine);
}
addEventListener('online', network); addEventListener('offline', network);
addEventListener('hashchange', render);
network(); render();
registerServiceWorker().catch(() => toast('No se pudo activar el modo sin conexión.'));
document.getElementById('splash').classList.add('done');
