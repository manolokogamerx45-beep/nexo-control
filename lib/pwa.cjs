// API de la PWA de NEXO (/api/pwa/v1/*). El cliente se publica en otro origen (GitHub Pages),
// así que esta API usa CORS limitado a PWA_ORIGIN y sesión con token Bearer en lugar de cookie.
const { randomUUID } = require('node:crypto');
const A = require('./auth.cjs');
const { createPush } = require('./push.cjs');
const { render: renderFicha } = require('../pwa/js/ficha-render.js');
const PREFIX = '/api/pwa/v1';
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const usable = b => !b.expiry || b.expiry >= today();
const units = q => Math.round(q) / 1000;

function allowedOrigins(origin) {
  const list = String(process.env.PWA_ORIGIN || '').split(',').map(s => s.trim()).filter(Boolean);
  for (const item of list) {
    let parsed; try { parsed = new URL(item); } catch { throw new Error('PWA_ORIGIN contiene un origen inválido.'); }
    if (parsed.origin !== item) throw new Error('PWA_ORIGIN debe contener orígenes sin ruta ni barra final.');
    if (process.env.NODE_ENV === 'production' && parsed.protocol !== 'https:') throw new Error('PWA_ORIGIN debe usar HTTPS en producción.');
  }
  return new Set([origin, ...list]);
}

function createPwaApi({ db, json, body, clientIp, origin, operations, pushSender }) {
  const origins = allowedOrigins(origin);
  const push = createPush({ db, origin, sender: pushSender });
  const bearer = req => /^Bearer ([A-Za-z0-9_-]{43})$/.exec(String(req.headers.authorization || ''))?.[1];
  async function authenticate(req) {
    const user = await A.sessionUser(db, bearer(req));
    if (!user) A.bad('Inicia sesión para continuar.', 401);
    if (user.status !== 'active') A.bad('Tu cuenta está pendiente de aprobación.', 403);
    return user;
  }
  const staff = user => { if (user.role === 'solicitante') A.bad('Tu perfil no consulta existencias.', 403); };

  async function inventory() {
    const [company, articles, warehouses, partners, batches, policies] = await Promise.all([
      db.operationGet('settings', 'company'), db.operationList('articles'), db.operationList('warehouses'),
      db.operationList('partners'), db.operationList('batches'), db.operationList('policies')]);
    const stock = new Map();
    for (const b of batches) if (usable(b)) {
      const key = b.articleId + '|' + b.warehouseId;
      stock.set(key, (stock.get(key) || 0) + b.quantity - (b.reserved || 0));
    }
    const minimums = new Map(policies.map(p => [p.articleId + '|' + p.warehouseId, p.minimum]));
    const ws = warehouses.filter(w => w.active !== false).sort((a, b) => a.name.localeCompare(b.name));
    return {
      company: { name: company?.name || 'Mi empresa' },
      generatedAt: new Date().toISOString(),
      warehouses: ws.map(w => ({ id: w.id, name: w.name })),
      customers: partners.filter(p => p.kind !== 'Proveedor' && p.active !== false).map(p => ({ id: p.id, name: p.name, kind: p.kind })).sort((a, b) => a.name.localeCompare(b.name)),
      articles: articles.filter(a => a.active !== false).sort((a, b) => a.name.localeCompare(b.name)).map(a => {
        const byWarehouse = {}, minimum = {}; let low = false;
        for (const w of ws) {
          const key = a.id + '|' + w.id, qty = stock.get(key) || 0;
          byWarehouse[w.id] = units(qty);
          if (minimums.has(key)) { minimum[w.id] = units(minimums.get(key)); if (qty < minimums.get(key)) low = true; }
        }
        return { id: a.id, sku: a.sku, barcode: a.barcode || '', name: a.name, unit: a.unit, stock: byWarehouse, minimum,
          total: units(Object.values(byWarehouse).reduce((n, q) => n + Math.round(q * 1000), 0)), low };
      })
    };
  }

  // Estado de la ficha del artículo: existencias por almacén, lotes en orden PEPS y movimientos.
  async function fichaState(sku) {
    const code = String(sku || '').trim().toUpperCase();
    if (!/^[A-Z0-9._-]{1,40}$/.test(code)) A.bad('SKU inválido.');
    const articles = await db.operationList('articles');
    const article = articles.find(a => a.sku === code) || articles.find(a => a.barcode && a.barcode === code);
    if (!article || article.active === false) A.bad('No existe un artículo activo con ese SKU.', 404);
    const [company, warehouses, batches, events, policies] = await Promise.all([db.operationGet('settings', 'company'), db.operationList('warehouses'),
      db.operationList('batches', 'articleId', article.id), db.operationList('events', 'articleId', article.id), db.operationList('policies')]);
    const names = new Map(warehouses.map(w => [w.id, w.name]));
    const ws = warehouses.filter(w => w.active !== false).sort((a, b) => a.name.localeCompare(b.name)).map(w => {
      const qty = batches.filter(b => b.warehouseId === w.id && usable(b)).reduce((n, b) => n + b.quantity - (b.reserved || 0), 0);
      const policy = policies.find(p => p.articleId === article.id && p.warehouseId === w.id);
      return { id: w.id, name: w.name, qty: units(qty), minimum: policy ? units(policy.minimum) : null };
    });
    const lots = batches.filter(b => b.quantity - (b.reserved || 0) > 0)
      .sort((a, b) => a.receivedAt.localeCompare(b.receivedAt) || a.id.localeCompare(b.id))
      .map(b => ({ lot: b.lot, warehouse: names.get(b.warehouseId) || '—', available: units(b.quantity - (b.reserved || 0)), expiry: b.expiry || null, expired: !usable(b), receivedAt: b.receivedAt, location: b.location || '' }));
    const movements = events.sort((a, b) => b.at.localeCompare(a.at)).slice(0, 8)
      .map(e => ({ at: e.at, type: e.type, qty: units(e.qty), warehouse: names.get(e.warehouseId) || '—', reference: e.reference || e.destination || '' }));
    return { source: 'server', generatedAt: new Date().toISOString(), company: company?.name || 'Mi empresa',
      article: { id: article.id, sku: article.sku, name: article.name, unit: article.unit, barcode: article.barcode || '' },
      warehouses: ws, total: units(ws.reduce((n, w) => n + Math.round(w.qty * 1000), 0)), lots, movements };
  }

  // Push «NEXO · Stock bajo» cuando una salida deja el artículo por debajo del mínimo del almacén.
  async function lowStockAlert(articleId, warehouseId) {
    const [article, warehouse, policy, batches] = await Promise.all([db.operationGet('articles', articleId), db.operationGet('warehouses', warehouseId),
      db.operationGet('policies', articleId + '_' + warehouseId), db.operationList('batches', 'articleId', articleId)]);
    if (!article || !policy) return;
    const qty = batches.filter(b => b.warehouseId === warehouseId && usable(b)).reduce((n, b) => n + b.quantity - (b.reserved || 0), 0);
    if (qty >= policy.minimum) return;
    const n = v => units(v).toLocaleString('es-MX', { maximumFractionDigits: 3 });
    await push.notify(s => ['administrador', 'almacen', 'compras'].includes(s.role), {
      title: 'NEXO · Stock bajo',
      body: `${article.name} (${article.sku}) quedó en ${n(qty)} ${article.unit} en ${warehouse?.name || 'el almacén'}. Mínimo: ${n(policy.minimum)}.`,
      url: '#/articulo/' + encodeURIComponent(article.sku), tag: 'stock-' + articleId + '-' + warehouseId });
  }

  async function handle(req, res, url) {
    const route = url.pathname.slice(PREFIX.length) || '/';
    const requestOrigin = req.headers.origin;
    if (requestOrigin && origins.has(requestOrigin)) res.setHeader('Access-Control-Allow-Origin', requestOrigin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Expose-Headers', 'X-Nexo-Rendered');
    if (req.method === 'OPTIONS') {
      if (!requestOrigin || !origins.has(requestOrigin)) A.bad('Origen de solicitud no permitido.', 403);
      res.writeHead(204, { 'Access-Control-Allow-Methods': 'GET, POST, DELETE', 'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Max-Age': '600' });
      return res.end();
    }
    // Sin cookies no hay CSRF, pero solo los orígenes publicados pueden escribir.
    if (req.method !== 'GET' && !origins.has(requestOrigin)) A.bad('Origen de solicitud no permitido.', 403);

    if (route === '/sesion' && req.method === 'POST') {
      const input = await body(req), email = A.emailOf(input.email);
      await A.rateLimit(db, 'login-ip:' + clientIp(req), 30); await A.rateLimit(db, 'login-email:' + A.digest(email), 10);
      const user = await db.findUser('email', email);
      if (!await A.verifyPassword(input.password, user?.password_hash) || user.status === 'disabled') A.bad('Correo o contraseña incorrectos.', 401);
      if (user.status !== 'active') A.bad('Tu cuenta está pendiente de aprobación.', 403);
      const token = await A.createSession(db, user.id);
      await A.audit(db, user.id, user.id, 'session.login.pwa');
      return json(res, 200, { token, user: A.publicUser(user) });
    }
    if (route === '/sesion' && req.method === 'DELETE') {
      const token = bearer(req); if (token) await db.deleteSession(A.digest(token));
      return json(res, 200, { ok: true });
    }
    if (route === '/me' && req.method === 'GET') return json(res, 200, { user: A.publicUser(await authenticate(req)) });
    if (route === '/inventario' && req.method === 'GET') {
      staff(await authenticate(req));
      return json(res, 200, await inventory());
    }
    if (route === '/salidas' && req.method === 'POST') {
      // Background Sync: la misma salida puede llegar varias veces (reintentos, dos pestañas, red intermitente).
      // operationId es la llave de idempotencia: la operación se aplica una sola vez y los reenvíos reciben el mismo resultado.
      const user = await authenticate(req), input = await body(req);
      if (typeof input.operationId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(input.operationId)) A.bad('Identificador de operación inválido.');
      const duplicate = !!await db.operationGet('commands', user.id + '_' + input.operationId);
      const payload = { articleId: input.articleId, warehouseId: input.warehouseId, partnerId: input.partnerId, quantity: input.quantity, reference: input.reference, _operationId: input.operationId };
      const result = await operations.handle(user, 'POST', '/issues', payload);
      const lots = await Promise.all(result.allocations.map(async a => ({ lot: (await db.operationGet('batches', a.batchId))?.lot || '—', qty: units(a.qty) })));
      if (!duplicate) await lowStockAlert(payload.articleId, payload.warehouseId).catch(() => {});
      return json(res, 200, { ok: true, operationId: input.operationId, duplicate, lots });
    }
    if (route === '/push/clave' && req.method === 'GET') return json(res, 200, { enabled: push.enabled, publicKey: push.publicKey });
    if (route === '/push/suscripcion' && req.method === 'POST') {
      const user = await authenticate(req), input = await body(req);
      if (!push.enabled) A.bad('Las notificaciones push no están configuradas en el servidor.', 503);
      await push.subscribe(user, input.subscription);
      return json(res, 200, { ok: true });
    }
    if (route === '/push/suscripcion' && req.method === 'DELETE') {
      const user = await authenticate(req), input = await body(req);
      await push.unsubscribe(user, input.endpoint);
      return json(res, 200, { ok: true });
    }
    if (route === '/push/prueba' && req.method === 'POST') {
      const user = await authenticate(req);
      await A.rateLimit(db, 'push-test:' + user.id, 10);
      const result = await push.notify(s => s.userId === user.id, { title: 'NEXO · Notificaciones activas', body: `Hola, ${user.name}. Te avisaremos cuando un artículo quede bajo su mínimo.`, url: '#/inventario', tag: 'nexo-prueba' });
      return json(res, 200, result);
    }
    const ficha = /^\/articulo\/([^/]+)$/.exec(route);
    if (ficha && req.method === 'GET') {
      // SSR: el HTML de la ficha se genera aquí y el cliente solo lo hidrata.
      staff(await authenticate(req));
      const state = await fichaState(decodeURIComponent(ficha[1]));
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'X-Nexo-Rendered': state.generatedAt });
      return res.end(renderFicha(state));
    }
    A.bad('Endpoint no encontrado.', 404);
  }
  return { handle, PREFIX, authenticate, inventory, fichaState, units, usable };
}
module.exports = { createPwaApi, PREFIX };
