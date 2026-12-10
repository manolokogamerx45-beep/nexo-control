// Vista Inventario: renderizado del lado del cliente (CSR) a partir del JSON de la API.
import { esc } from './app.js';
import { inventory, isDemo, getSession } from './api.js';

const fmt = n => Number(n).toLocaleString('es-MX', { maximumFractionDigits: 3 });
const time = iso => new Date(iso).toLocaleString('es-MX', { dateStyle: 'short', timeStyle: 'short' });

export async function inventario(root) {
  if (!isDemo() && !(await getSession()).token) { location.hash = '#/'; return; }
  const { data, cached } = await inventory();
  root.innerHTML = `
    <h1>Inventario</h1>
    <p class="lead">${esc(data.company.name)} · ${data.articles.length} artículos · ${cached ? 'copia guardada del ' : 'actualizado '}${time(data.generatedAt)}</p>
    ${cached ? '<p class="notice">Sin conexión: se muestran los datos guardados en este dispositivo.</p>' : ''}
    <input class="search" id="q" type="search" placeholder="Buscar por nombre, SKU o código de barras" aria-label="Buscar artículo">
    <label class="field">Almacén<select id="w"><option value="">Todos los almacenes</option>
      ${data.warehouses.map(w => `<option value="${esc(w.id)}">${esc(w.name)}</option>`).join('')}</select></label>
    <div class="card"><ul class="list" id="rows"></ul></div>`;
  const rows = root.querySelector('#rows'), q = root.querySelector('#q'), w = root.querySelector('#w');
  function paint() {
    const term = q.value.trim().toLowerCase(), wid = w.value;
    const list = data.articles.filter(a => !term || [a.name, a.sku, a.barcode].some(v => String(v).toLowerCase().includes(term)));
    rows.innerHTML = list.map(a => {
      const qty = wid ? a.stock[wid] || 0 : a.total;
      const low = wid ? a.minimum[wid] !== undefined && qty < a.minimum[wid] : a.low;
      return `<li><a class="row" href="#/articulo/${encodeURIComponent(a.sku)}"><span><strong>${esc(a.name)}</strong><small>${esc(a.sku)}${low ? ' · <span class="pill warn">Bajo mínimo</span>' : ''}</small></span>
        <span class="qty">${fmt(qty)} <small>${esc(a.unit)}</small></span></a></li>`;
    }).join('') || '<li class="skeleton">Sin resultados.</li>';
  }
  q.addEventListener('input', paint); w.addEventListener('change', paint); paint();
}
