// API de la PWA de NEXO (/api/pwa/v1/*). El cliente se publica en otro origen (GitHub Pages),
// así que esta API usa CORS limitado a PWA_ORIGIN y sesión con token Bearer en lugar de cookie.
const { randomUUID } = require('node:crypto');
const A = require('./auth.cjs');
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

function createPwaApi({ db, json, body, clientIp, origin, operations }) {
  const origins = allowedOrigins(origin);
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
    A.bad('Endpoint no encontrado.', 404);
  }
  return { handle, PREFIX, authenticate, inventory, units, usable };
}
module.exports = { createPwaApi, PREFIX };
