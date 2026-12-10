// Pruebas de la PWA (C12): API para GitHub Pages, SSR, Background Sync sin duplicados, push y archivos del cliente.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const ORIGIN = 'http://127.0.0.1:4173', PAGES = 'https://ejemplo.github.io';
const pwaFile = f => fs.readFileSync(path.join(__dirname, '..', 'pwa', f), 'utf8');

async function setup(t) {
  process.env.PWA_ORIGIN = PAGES;
  delete require.cache[require.resolve('../server.cjs')];
  const { createApp } = require('../server.cjs');
  const A = require('../lib/auth.cjs');
  const sent = [];
  const app = createApp({ database: { memory: true }, origin: ORIGIN, googleClientId: '', googleClientSecret: '', pushSender: async (s, p) => sent.push(JSON.parse(p)) });
  await app.ready;
  await new Promise(r => app.server.listen(0, '127.0.0.1', r));
  t.after(async () => { await new Promise(r => app.server.close(r)); await app.closed; delete process.env.PWA_ORIGIN; });
  const base = 'http://127.0.0.1:' + app.server.address().port;
  const admin = await app.db.createUser({ id: randomUUID(), email: 'admin@nexo.test', name: 'Admin', role: 'administrador', status: 'active', password_hash: await A.hashPassword('ClaveSegura2026!'), created_at: new Date().toISOString() });
  const cookie = 'nexo_session=' + await A.createSession(app.db, admin.id);
  const op = async (p, body) => { const r = await fetch(base + '/api/v1/operations' + p, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: ORIGIN, Cookie: cookie }, body: JSON.stringify(body) }); const d = await r.json(); assert.equal(r.status, 200, d.error); return d; };
  const w = await op('/warehouses', { name: 'Central', location: 'QRO' });
  const prov = await op('/partners', { name: 'Proveedor', kind: 'Proveedor', reference: 'X' });
  const client = await op('/partners', { name: 'Sucursal', kind: 'Punto de venta', reference: 'Y' });
  const a = await op('/articles', { sku: 'ART-01', name: 'Tornillo <b>', kind: 'Mercancía', unit: 'pzas' });
  await op('/receipts', { articleId: a.id, warehouseId: w.id, partnerId: prov.id, lot: 'L1', quantity: 10, reference: 'R1' });
  await op('/policies', { articleId: a.id, warehouseId: w.id, minimum: 5 });
  const call = (p, { method = 'GET', body, token, origin = PAGES } = {}) => fetch(base + '/api/pwa/v1' + p, { method,
    headers: { ...(origin ? { Origin: origin } : {}), ...(token ? { Authorization: 'Bearer ' + token } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const login = await (await call('/sesion', { method: 'POST', body: { email: 'admin@nexo.test', password: 'ClaveSegura2026!' } })).json();
  return { app, call, token: login.token, w, client, a, sent };
}

test('CORS solo para el origen de GitHub Pages y sesión con token Bearer', async t => {
  const { call, token } = await setup(t);
  assert.match(token, /^[A-Za-z0-9_-]{43}$/);
  const pre = await call('/inventario', { method: 'OPTIONS' });
  assert.equal(pre.status, 204); assert.equal(pre.headers.get('access-control-allow-origin'), PAGES);
  assert.equal((await call('/inventario', { method: 'OPTIONS', origin: 'https://malicioso.example' })).status, 403);
  assert.equal((await call('/sesion', { method: 'POST', origin: 'https://malicioso.example', body: { email: 'a@b.c', password: 'x' } })).status, 403);
  assert.equal((await call('/inventario')).status, 401);
  const inv = await call('/inventario', { token });
  assert.equal(inv.status, 200); assert.equal((await inv.json()).articles[0].total, 10);
});

test('la ficha se genera en el servidor (SSR) con datos escapados y estado para hidratar', async t => {
  const { call, token } = await setup(t);
  const r = await call('/articulo/ART-01', { token });
  assert.match(r.headers.get('content-type'), /^text\/html/);
  const html = await r.text();
  assert.match(html, /^<article class="ficha" data-ficha data-sku="ART-01" data-source="server">/);
  assert.ok(html.includes('Tornillo &lt;b&gt;') && !html.includes('Tornillo <b>'));
  const state = JSON.parse(/<script type="application\/json" data-ficha-state>(.*)<\/script>/.exec(html)[1]);
  assert.equal(state.lots[0].lot, 'L1');
  assert.equal((await call('/articulo/NO-EXISTE', { token })).status, 404);
});

test('Background Sync: reenviar la misma salida no la duplica y el stock bajo envía push', async t => {
  const { call, token, w, client, a, sent, app } = await setup(t);
  await app.db.operationSave('pushsubs', 'x', { id: 'x', userId: 'u', role: 'almacen', endpoint: 'https://fcm.googleapis.com/fcm/send/abc', keys: { p256dh: 'a'.repeat(30), auth: 'b'.repeat(16) } });
  const body = { operationId: randomUUID(), articleId: a.id, warehouseId: w.id, partnerId: client.id, quantity: '6', reference: 'REM-1' };
  const [one, two] = await Promise.all([call('/salidas', { method: 'POST', body, token }), call('/salidas', { method: 'POST', body, token })]);
  assert.deepEqual([one.status, two.status], [200, 200]);
  const third = await (await call('/salidas', { method: 'POST', body, token })).json();
  assert.equal(third.duplicate, true);
  const inv = await (await call('/inventario', { token })).json();
  assert.equal(inv.articles[0].total, 4, 'se descontó una sola vez');
  assert.equal(sent.length, 1);
  assert.equal(sent[0].title, 'NEXO · Stock bajo');
  assert.match(sent[0].body, /Tornillo <b> \(ART-01\) quedó en 4 pzas en Central/);
  assert.equal((await call('/salidas', { method: 'POST', body: { ...body, operationId: 'x' }, token })).status, 400);
});

test('push: solo servicios push reales (sin SSRF) y aviso de prueba', async t => {
  const { call, token, sent } = await setup(t);
  const sub = endpoint => call('/push/suscripcion', { method: 'POST', token, body: { subscription: { endpoint, keys: { p256dh: 'a'.repeat(40), auth: 'b'.repeat(16) } } } });
  assert.equal((await sub('http://169.254.169.254/latest')).status, 400);
  assert.equal((await sub('https://intranet.local/push')).status, 400);
  assert.equal((await sub('https://fcm.googleapis.com/fcm/send/xyz')).status, 200);
  const r = await (await call('/push/prueba', { method: 'POST', token, body: {} })).json();
  assert.equal(r.sent, 1); assert.equal(sent.at(-1).title, 'NEXO · Notificaciones activas');
});

test('cliente PWA: manifiesto, precarga, versión y sin claves privadas', () => {
  const manifest = JSON.parse(pwaFile('manifest.webmanifest'));
  assert.equal(manifest.display, 'standalone');
  assert.equal(manifest.start_url, './?source=pwa'); assert.equal(manifest.scope, './');
  for (const size of ['192x192', '512x512']) {
    const icon = manifest.icons.find(i => i.sizes === size && i.purpose === 'any');
    const png = fs.readFileSync(path.join(__dirname, '..', 'pwa', icon.src));
    assert.equal(png.readUInt32BE(16) + 'x' + png.readUInt32BE(20), size);
  }
  assert.match(pwaFile('styles.css'), new RegExp('--bg:' + manifest.background_color));
  const sw = pwaFile('sw.js');
  const shell = eval(/const SHELL = (\[[\s\S]*?\]);/.exec(sw)[1]);
  for (const f of shell.filter(f => f !== './')) assert.ok(fs.existsSync(path.join(__dirname, '..', 'pwa', f)), 'falta ' + f);
  for (const f of fs.readdirSync(path.join(__dirname, '..', 'pwa', 'js'))) assert.ok(shell.includes('js/' + f), 'sin precargar: js/' + f);
  assert.equal(/const VERSION = '([^']+)'/.exec(sw)[1], /version: '([^']+)'/.exec(pwaFile('config.js'))[1]);
  assert.ok(!/skipWaiting\(\)/.test(sw.split("self.addEventListener('message'")[0]), 'el SW nuevo debe esperar al usuario');
  const all = fs.readdirSync(path.join(__dirname, '..', 'pwa'), { recursive: true }).filter(f => /\.(js|json|html|webmanifest)$/.test(f)).map(f => pwaFile(f)).join('\n');
  assert.ok(!/PRIVATE KEY|private_key|VAPID_PRIVATE_KEY\s*=|AIza[0-9A-Za-z_-]{30}/.test(all));
  const base = /apiBase: '([^']*)'/.exec(pwaFile('config.js'))[1];
  assert.ok(base === '' || base.startsWith('https://'));
});

test('La PWA se publica en /pwa/ del mismo servidor, con apiBase del propio origen y sin rutas fuera de pwa/', async t => {
  const { app } = await setup(t);
  const base = 'http://127.0.0.1:' + app.server.address().port;
  const redirect = await fetch(base + '/pwa', { redirect: 'manual' });
  assert.equal(redirect.status, 302); assert.equal(redirect.headers.get('location'), '/pwa/');
  const index = await fetch(base + '/pwa/');
  assert.equal(index.status, 200); assert.match(index.headers.get('content-type'), /text\/html/);
  assert.match(await index.text(), /manifest\.webmanifest/);
  const manifest = await fetch(base + '/pwa/manifest.webmanifest');
  assert.match(manifest.headers.get('content-type'), /application\/manifest\+json/);
  assert.equal((await manifest.json()).display, 'standalone');
  const sw = await fetch(base + '/pwa/sw.js');
  assert.equal(sw.status, 200); assert.equal(sw.headers.get('cache-control'), 'no-cache');
  const config = await (await fetch(base + '/pwa/config.js')).text();
  assert.match(config, new RegExp("apiBase: \"" + ORIGIN.replace(/[.]/g, '\\.') + "\""));
  for (const bad of ['/pwa/../server.cjs', '/pwa/%2e%2e/server.cjs', '/pwa/README.md', '/pwa/.env', '/pwa/js/../../lib/auth.cjs'])
    assert.equal((await fetch(base + bad)).status, 404, bad);
  assert.equal((await fetch(base + '/pwa/index.html', { method: 'POST', headers: { Origin: ORIGIN } })).status, 405);
});
