// Ficha del artículo: el HTML llega ya renderizado por el servidor (SSR) y aquí solo se hidrata:
// se lee el estado embebido, se activan los botones y se actualiza la antigüedad de los datos.
import { toast } from './app.js';
import { api, isDemo, demo, getSession } from './api.js';
import { prefs } from './prefs.js';

function ago(iso) {
  const min = Math.round((Date.now() - Date.parse(iso)) / 60000);
  return min < 1 ? 'hace un momento' : min < 60 ? `hace ${min} min` : `hace ${Math.round(min / 60)} h`;
}

async function demoState(sku) {
  await import('./ficha-render.js');
  const { data } = await demo(), inv = (await self.NexoStore.get('demo-inventario')) || data.inventario;
  const a = inv.articles.find(x => x.sku === sku || (x.barcode && x.barcode === sku));
  if (!a) throw new Error('No existe un artículo con ese SKU.');
  const fichas = (await self.NexoStore.get('demo-fichas')) || data.fichas;
  const names = Object.fromEntries(inv.warehouses.map(w => [w.id, w.name])), extra = fichas[a.sku] || { lots: [], movements: [] };
  return {
    source: 'client', generatedAt: new Date().toISOString(), company: inv.company.name,
    article: { id: a.id, sku: a.sku, name: a.name, unit: a.unit, barcode: a.barcode },
    warehouses: inv.warehouses.map(w => ({ id: w.id, name: w.name, qty: a.stock[w.id] || 0, minimum: a.minimum[w.id] ?? null })),
    total: a.total,
    lots: extra.lots.filter(l => l.available > 0).map(l => ({ ...l, warehouse: names[l.warehouseId], expired: false })),
    movements: extra.movements.slice().sort((x, y) => y.at.localeCompare(x.at)).slice(0, 8).map(m => ({ ...m, warehouse: names[m.warehouseId] }))
  };
}

export async function ficha(root, [sku], query) {
  if (!isDemo() && !(await getSession()).token) { location.hash = '#/'; return; }
  let html, cached = false;
  if (isDemo()) { const state = await demoState(sku); html = self.NexoFicha.render(state); }
  else {
    const { response, data } = await api('/articulo/' + encodeURIComponent(sku) + (query.get('fresh') ? '?fresh=1' : ''), { accept: 'text/html' });
    html = data; cached = !!response.headers.get('X-Nexo-Cache');
  }
  root.innerHTML = html;
  hydrate(root, { cached, sku });
}

export function hydrate(root, { cached }) {
  const el = root.querySelector('[data-ficha]');
  const state = JSON.parse(el.querySelector('[data-ficha-state]').textContent);
  if (cached) el.insertAdjacentHTML('afterbegin', '<p class="notice">Mostrando la copia guardada de esta ficha; se renueva en segundo plano cuando hay conexión.</p>');
  const age = el.querySelector('[data-age]'), label = state.source === 'server' ? 'Generada en el servidor' : 'Generada en el navegador (demostración)';
  const tick = () => { if (document.contains(age)) age.textContent = `${label} ${ago(state.generatedAt)}`; else clearInterval(timer); };
  const timer = setInterval(tick, 30000); tick();
  const refresh = el.querySelector('[data-action="refresh"]'), share = el.querySelector('[data-action="share"]');
  refresh.disabled = false; share.disabled = false;
  refresh.addEventListener('click', () => {
    if (!navigator.onLine) return toast('Sin conexión: se muestra la copia guardada.');
    location.hash = `#/articulo/${encodeURIComponent(state.article.sku)}?fresh=${Date.now()}`;
  });
  share.addEventListener('click', async () => {
    const url = location.href.split('?')[0], text = `${state.article.name} (${state.article.sku}) · ${state.total} ${state.article.unit}`;
    try { if (navigator.share) await navigator.share({ title: 'NEXO', text, url }); else { await navigator.clipboard.writeText(url); toast('Enlace copiado.'); } }
    catch { /* el usuario canceló */ }
  });
  prefs.addRecent({ sku: state.article.sku, name: state.article.name });
  el.dataset.hydrated = 'true';
  return state;
}
