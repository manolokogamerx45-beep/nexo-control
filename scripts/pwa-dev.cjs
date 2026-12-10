// Entorno local de la PWA para pruebas y demostraciones:
//  - API de NEXO en http://127.0.0.1:4173 con base en memoria y datos de ejemplo.
//  - Cliente estático de pwa/ en http://127.0.0.1:8080 (como GitHub Pages), con apiBase apuntando a la API.
// Uso: node scripts/pwa-dev.cjs   (credenciales de prueba: almacen@nexo.test / NexoPrueba2026!)
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const API_PORT = Number(process.env.API_PORT || 4173), WEB_PORT = Number(process.env.WEB_PORT || 8080);
const API = `http://127.0.0.1:${API_PORT}`, WEB = `http://127.0.0.1:${WEB_PORT}`;
process.env.PWA_ORIGIN = WEB;
const { createApp } = require('../server.cjs');
const A = require('../lib/auth.cjs');
const pushed = [];
const app = createApp({ database: { memory: true }, origin: API, googleClientId: '', googleClientSecret: '',
  pushSender: async (subscription, payload) => { pushed.push({ endpoint: subscription.endpoint, payload: JSON.parse(payload) }); } });

async function seed() {
  await app.ready;
  const password = await A.hashPassword('NexoPrueba2026!');
  const user = { id: randomUUID(), email: 'almacen@nexo.test', name: 'Emmanuel (almacén)', password_hash: password, role: 'administrador', status: 'active', created_at: new Date().toISOString() };
  await app.db.createUser(user);
  const cookie = 'nexo_session=' + await A.createSession(app.db, user.id);
  const post = async (p, body) => {
    const r = await fetch(API + '/api/v1/operations' + p, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: API, Cookie: cookie }, body: JSON.stringify(body) });
    const data = await r.json(); if (!r.ok) throw new Error(p + ': ' + data.error); return data;
  };
  await fetch(API + '/api/v1/operations/company', { method: 'PATCH', headers: { 'Content-Type': 'application/json', Origin: API, Cookie: cookie }, body: JSON.stringify({ name: 'JIDE NEXO', logo: '' }) });
  const qro = await post('/warehouses', { name: 'Almacén Central Querétaro', location: 'Querétaro' });
  const sjr = await post('/warehouses', { name: 'Bodega San Juan del Río', location: 'San Juan del Río' });
  const prov = await post('/partners', { name: 'Distribuidora del Bajío', kind: 'Proveedor', reference: 'QRO' });
  await post('/partners', { name: 'Sucursal Centro', kind: 'Punto de venta', reference: 'QRO' });
  await post('/partners', { name: 'Ferretería El Puente', kind: 'Cliente', reference: 'SJR' });
  const items = [
    ['ART-001', 'Tornillo hexagonal 1/4" (caja 100)', 'pzas', '7501234567890', [[qro, 'L-2409', 120], [qro, 'L-2411', 80], [sjr, 'L-2410', 40]], [[qro, 50], [sjr, 30]]],
    ['ART-002', 'Pintura vinílica blanca 19 L', 'pzas', '7501234567891', [[qro, 'PV-118', 14], [sjr, 'PV-120', 6]], [[qro, 10], [sjr, 5]]],
    ['ART-003', 'Cemento gris 50 kg', 'pzas', '7501234567892', [[qro, 'CG-77', 60], [sjr, 'CG-78', 25]], [[qro, 20]]],
    ['ART-004', 'Alambre recocido cal. 16', 'kg', '', [[qro, 'CB-12A', 350.5]], [[qro, 100]]],
    ['ART-005', 'Guantes de nitrilo talla M', 'pzas', '7501234567894', [[qro, 'GN-55', 8], [sjr, 'GN-56', 60]], [[qro, 20]]]
  ];
  for (const [sku, name, unit, barcode, lots, mins] of items) {
    const a = await post('/articles', { sku, name, kind: 'Mercancía', unit, barcode });
    for (const [w, lot, quantity] of lots) await post('/receipts', { articleId: a.id, warehouseId: w.id, partnerId: prov.id, lot, quantity, reference: 'REC-' + lot, location: 'A-01-1' });
    for (const [w, minimum] of mins) await post('/policies', { articleId: a.id, warehouseId: w.id, minimum });
  }
}

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png' };
const root = path.join(__dirname, '..', 'pwa');
const web = http.createServer((req, res) => {
  if (req.url === '/__pushed') { res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify(pushed)); }
  let file = decodeURIComponent(new URL(req.url, WEB).pathname);
  if (file.endsWith('/')) file += 'index.html';
  const full = path.join(root, path.normalize(file));
  if (!full.startsWith(root) || !fs.existsSync(full) || fs.statSync(full).isDirectory()) { res.writeHead(404); return res.end('No encontrado'); }
  let body = fs.readFileSync(full);
  // Igual que en la publicación: config.js con la URL de la API. SW_VERSION permite probar el aviso de actualización.
  if (file === '/config.js') body = Buffer.from(body.toString().replace("apiBase: ''", `apiBase: '${API}'`));
  // En producción la API es https:; en local se permite su origen http en la CSP.
  if (file === '/index.html') body = Buffer.from(body.toString().replace("connect-src 'self' https:", `connect-src 'self' https: ${API}`));
  if (file === '/sw.js' && process.env.SW_VERSION_FILE && fs.existsSync(process.env.SW_VERSION_FILE))
    body = Buffer.from(body.toString().replace(/const VERSION = '[^']+';/, `const VERSION = '${fs.readFileSync(process.env.SW_VERSION_FILE, 'utf8').trim()}';`));
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(full)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
  res.end(body);
});

app.ready.then(() => new Promise(r => app.server.listen(API_PORT, '127.0.0.1', r))).then(seed).then(() => {
  web.listen(WEB_PORT, '127.0.0.1', () => console.log(`NEXO API ${API}\nNEXO PWA ${WEB}\nUsuario: almacen@nexo.test / NexoPrueba2026!`));
}).catch(error => { console.error(error); process.exit(1); });
