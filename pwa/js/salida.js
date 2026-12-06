// Registrar salida PEPS. La salida se guarda primero en la cola de IndexedDB y se envía con
// Background Sync (o al recuperar la conexión), así funciona igual con o sin red.
import { esc, toast } from './app.js';
import { inventory, isDemo, getSession, demo } from './api.js';
import { prefs } from './prefs.js';
import './outbox-sync.js';
import { mountScanner } from './scanner.js';
const store = self.NexoStore;

export async function requestSync() {
  const reg = await navigator.serviceWorker?.ready;
  if (reg && 'sync' in reg) { try { await reg.sync.register(self.NexoSync.TAG); return 'sync'; } catch { /* permiso denegado: respaldo */ } }
  if (navigator.onLine) await self.NexoSync.flush().catch(() => {});
  return 'page';
}

const fmt = n => Number(n).toLocaleString('es-MX', { maximumFractionDigits: 3 });

export async function salida(root, params, query) {
  if (!isDemo() && !(await getSession()).token) { location.hash = '#/'; return; }
  const { data } = await inventory();
  if (isDemo() && !(await store.get('demo-fichas'))) await store.set('demo-fichas', (await demo()).data.fichas);
  let operationId = crypto.randomUUID();
  const warehouse = prefs.warehouse && data.warehouses.some(w => w.id === prefs.warehouse) ? prefs.warehouse : data.warehouses[0]?.id;
  root.innerHTML = `
    <h1>Registrar salida PEPS</h1>
    <p class="lead">Escanea o escribe el SKU. NEXO descuenta primero los lotes más antiguos.</p>
    <form id="salida" class="card" novalidate>
      <div id="scanner-slot"></div>
      <label class="field">SKU o código de barras<input id="code" name="code" autocomplete="off" autocapitalize="characters" required value="${esc(query.get('sku') || '')}"></label>
      <p class="muted" id="article">Escribe un SKU para ver el artículo.</p>
      <label class="field">Almacén<select name="warehouseId" required>${data.warehouses.map(w => `<option value="${esc(w.id)}" ${w.id === warehouse ? 'selected' : ''}>${esc(w.name)}</option>`).join('')}</select></label>
      <label class="field">Cliente o punto de venta<select name="partnerId" required>${data.customers.map(c => `<option value="${esc(c.id)}">${esc(c.name)} · ${esc(c.kind)}</option>`).join('')}</select></label>
      <label class="field">Cantidad<input name="quantity" type="number" inputmode="decimal" min="0" step="any" required></label>
      <label class="field">Referencia<input name="reference" maxlength="80" required placeholder="Ej. REM-1024"></label>
      <p class="error" id="form-error" hidden></p>
      <div class="actions"><button class="btn primary" type="submit">Registrar salida</button></div>
    </form>
    <section class="card"><h2>Pendientes de enviar</h2><ul class="list" id="queue"></ul>
      <div class="actions"><button class="btn small" id="send-now" type="button">Enviar ahora</button></div></section>`;
  const form = root.querySelector('#salida'), code = form.querySelector('#code'), info = form.querySelector('#article'), error = form.querySelector('#form-error');
  const find = value => { const c = value.trim().toUpperCase(); return c && data.articles.find(a => a.sku === c || (a.barcode && a.barcode === c)); };
  const show = () => {
    const a = find(code.value), w = form.warehouseId.value;
    info.innerHTML = a ? `<strong>${esc(a.name)}</strong> · disponible en este almacén: ${fmt(a.stock[w] || 0)} ${esc(a.unit)}` : code.value.trim() ? 'No hay un artículo con ese código en el inventario guardado.' : 'Escribe un SKU para ver el artículo.';
  };
  mountScanner(form.querySelector('#scanner-slot'), code);
  code.addEventListener('input', show); form.warehouseId.addEventListener('change', () => { prefs.warehouse = form.warehouseId.value; show(); }); show();

  async function paintQueue() {
    const items = await store.outboxAll(), list = root.querySelector('#queue');
    if (!list) return;
    list.innerHTML = items.map(i => `<li class="row"><span><strong>${esc(i.label.name)} · ${fmt(i.payload.quantity)} ${esc(i.label.unit)}</strong>
      <small>${esc(i.label.warehouse)} · ${esc(i.payload.reference)}${i.error ? ' · ' + esc(i.error) : ''}</small></span>
      <span class="pill ${i.status === 'rechazada' ? 'danger' : 'warn'}">${i.status === 'rechazada' ? 'Rechazada' : 'Pendiente'}</span></li>`).join('') || '<li class="muted">No hay salidas pendientes.</li>';
  }
  paintQueue();
  const channel = new BroadcastChannel('nexo-sync');
  channel.onmessage = ({ data: m }) => {
    if (!document.contains(form)) return channel.close();
    if (m.type === 'sent') toast(m.duplicate ? 'La salida ya estaba registrada; no se duplicó.' : 'Salida registrada: ' + m.lots.map(l => `${l.lot} (${fmt(l.qty)})`).join(', '));
    if (m.type === 'done') paintQueue();
  };
  root.querySelector('#send-now').addEventListener('click', async () => {
    if (!navigator.onLine) return toast('Sin conexión: se enviará al reconectar.');
    try { await self.NexoSync.flush(); } catch (e) { toast(e.message); }
  });

  form.addEventListener('submit', async event => {
    event.preventDefault(); error.hidden = true;
    const a = find(code.value), w = form.warehouseId.value, qty = Number(form.quantity.value), reference = form.reference.value.trim();
    const fail = message => { error.textContent = message; error.hidden = false; };
    if (!a) return fail('Escanea o escribe un SKU válido.');
    if (!(qty > 0) || !/^\d+(\.\d{1,3})?$/.test(form.quantity.value)) return fail('Escribe una cantidad mayor que cero, con hasta tres decimales.');
    if (a.unit === 'pzas' && !Number.isInteger(qty)) return fail('Las piezas requieren cantidades enteras.');
    if (qty > (a.stock[w] || 0)) return fail(`Solo hay ${fmt(a.stock[w] || 0)} ${a.unit} disponibles en este almacén.`);
    if (!reference) return fail('Escribe una referencia.');
    const item = { operationId, createdAt: new Date().toISOString(), status: 'pendiente', demo: isDemo(),
      payload: { articleId: a.id, warehouseId: w, partnerId: form.partnerId.value, quantity: form.quantity.value, reference },
      label: { sku: a.sku, name: a.name, unit: a.unit, warehouse: form.warehouseId.selectedOptions[0].text } };
    try { await store.outboxAdd(item); }
    catch { return fail('Esta salida ya está en la cola.'); } // doble clic: mismo operationId
    operationId = crypto.randomUUID();
    a.stock[w] = Math.round(((a.stock[w] || 0) - qty) * 1000) / 1000; // reserva visual mientras se envía
    form.quantity.value = ''; form.reference.value = ''; show(); paintQueue();
    const how = await requestSync();
    toast(navigator.onLine ? (how === 'sync' ? 'Salida en cola; enviando…' : 'Salida enviada.') : 'Sin conexión: la salida se enviará al reconectar.');
  });
}
