// Notificaciones push (C10) con Web Push + VAPID. Las claves viven en variables de entorno:
// VAPID_PUBLIC_KEY (pública, se entrega al cliente) y VAPID_PRIVATE_KEY (privada, nunca en el repositorio).
const { createHash } = require('node:crypto');
const A = require('./auth.cjs');
// Solo servicios push reales: evita que el servidor haga POST a direcciones arbitrarias (SSRF).
const PUSH_HOSTS = [/^fcm\.googleapis\.com$/, /^updates\.push\.services\.mozilla\.com$/, /\.notify\.windows\.com$/, /^web\.push\.apple\.com$/, /\.push\.apple\.com$/];

function createPush({ db, origin, sender }) {
  const publicKey = process.env.VAPID_PUBLIC_KEY || '', privateKey = process.env.VAPID_PRIVATE_KEY || '';
  let send = sender;
  if (!send && publicKey && privateKey) {
    const webpush = require('web-push');
    webpush.setVapidDetails(process.env.VAPID_SUBJECT || origin, publicKey, privateKey);
    send = (subscription, payload) => webpush.sendNotification(subscription, payload, { TTL: 6 * 3600, urgency: 'high' });
  }
  const enabled = !!send;
  const idOf = endpoint => createHash('sha256').update(endpoint).digest('hex');

  function validate(sub) {
    if (!sub || typeof sub !== 'object' || typeof sub.endpoint !== 'string' || sub.endpoint.length > 1000) A.bad('Suscripción inválida.');
    let url; try { url = new URL(sub.endpoint); } catch { A.bad('Suscripción inválida.'); }
    if (url.protocol !== 'https:' || url.username || url.password || url.port || !PUSH_HOSTS.some(re => re.test(url.hostname))) A.bad('Servicio push no admitido.');
    const keys = sub.keys || {};
    if (typeof keys.p256dh !== 'string' || typeof keys.auth !== 'string' || !/^[A-Za-z0-9_-]{20,200}={0,2}$/.test(keys.p256dh) || !/^[A-Za-z0-9_-]{10,100}={0,2}$/.test(keys.auth)) A.bad('Suscripción inválida.');
    return { endpoint: url.href, keys: { p256dh: keys.p256dh, auth: keys.auth } };
  }
  async function subscribe(user, sub) {
    const clean = validate(sub), id = idOf(clean.endpoint);
    await db.operationSave('pushsubs', id, { id, userId: user.id, role: user.role, ...clean, createdAt: new Date().toISOString() });
  }
  async function unsubscribe(user, endpoint) {
    if (typeof endpoint !== 'string') A.bad('Suscripción inválida.');
    const id = idOf(endpoint), row = await db.operationGet('pushsubs', id);
    if (row && row.userId === user.id) await db.operationSave('pushsubs', id, null);
  }
  // Envía a todas las suscripciones que cumplan el filtro; borra las que el servicio push dio de baja (404/410).
  async function notify(filter, message) {
    if (!enabled) return { sent: 0 };
    const subs = (await db.operationList('pushsubs')).filter(filter);
    const payload = JSON.stringify({ title: message.title, body: message.body, url: message.url || '#/', tag: message.tag || 'nexo' });
    let sent = 0;
    await Promise.all(subs.map(async s => {
      try { await send({ endpoint: s.endpoint, keys: s.keys }, payload); sent++; }
      catch (error) { if (error.statusCode === 404 || error.statusCode === 410) await db.operationSave('pushsubs', s.id, null); }
    }));
    return { sent };
  }
  return { enabled, publicKey, subscribe, unsubscribe, notify };
}
module.exports = { createPush };
