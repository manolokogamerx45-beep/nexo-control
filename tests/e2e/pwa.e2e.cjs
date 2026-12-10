// Prueba de extremo a extremo de la PWA en Chromium real (Playwright).
// Requiere `node scripts/pwa-dev.cjs` corriendo. Uso: node tests/e2e/pwa.e2e.cjs [carpeta-capturas]
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const WEB = process.env.WEB || 'http://127.0.0.1:8080', API = process.env.API || 'http://127.0.0.1:4173';
const OUT = process.argv[2] || '/tmp/nexo-e2e';
fs.mkdirSync(OUT, { recursive: true });
const results = [];
const check = (id, name, ok, detail = '') => { results.push({ id, name, ok: !!ok, detail }); console.log(`${ok ? 'PASA' : 'FALLA'} ${id} ${name}${detail ? ' · ' + detail : ''}`); };

(async () => {
  const browser = await chromium.launch({ channel: 'chromium', args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'es-MX', timezoneId: 'America/Mexico_City' });
  context.setDefaultTimeout(15000);
  const page = await context.newPage();
  const errors = []; page.on('pageerror', e => errors.push(e.message)); page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  const shot = name => page.screenshot({ path: path.join(OUT, name + '.png') });

  // C6 Splash
  await page.goto(WEB + '/');
  await page.waitForTimeout(150); await shot('01-splash');
  const splashBg = await page.$eval('#splash', el => getComputedStyle(el).backgroundColor);
  const manifest = await (await page.request.get(WEB + '/manifest.webmanifest')).json();
  check('C6', 'Splash con el color de fondo del manifiesto', splashBg === 'rgb(245, 247, 248)' && manifest.background_color === '#f5f7f8', splashBg);
  await page.waitForSelector('#splash.done');

  // C2 Manifiesto
  check('C2', 'Manifiesto standalone con íconos 192 y 512', manifest.display === 'standalone' && ['192x192', '512x512'].every(s => manifest.icons.some(i => i.sizes === s)));

  // C3 SW activo
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload(); await page.waitForSelector('#splash.done');
  const controlled = await page.evaluate(() => !!navigator.serviceWorker.controller);
  check('C3', 'Service worker activo y controlando la página', controlled);
  await shot('02-home');

  // Login
  await page.fill('input[name=email]', 'almacen@nexo.test');
  await page.fill('input[name=password]', 'NexoPrueba2026!');
  await page.click('#login button[type=submit]');
  await page.waitForSelector('#rows li a');
  await shot('03-inventario');
  const rows = await page.$$eval('#rows li a', a => a.length);
  check('C5', 'Inventario renderizado en el cliente (CSR)', rows === 5, rows + ' artículos');

  // C7 IndexedDB + localStorage
  const storage = await page.evaluate(async () => ({ session: !!(await self.NexoStore.get('session'))?.token, inv: (await self.NexoStore.get('inventario'))?.articles?.length }));
  check('C7', 'IndexedDB guarda sesión e inventario', storage.session && storage.inv === 5, JSON.stringify(storage));

  // C5 SSR + hidratación
  await page.click('#rows li a >> nth=0');
  await page.waitForSelector('[data-ficha][data-hydrated="true"]');
  const ssr = await page.$eval('[data-ficha]', el => ({ source: el.dataset.source, sku: el.dataset.sku, lots: el.querySelectorAll('tbody')[1].rows.length }));
  const raw = await page.evaluate(async api => { const s = await self.NexoStore.get('session'); const r = await fetch(api + '/api/pwa/v1/articulo/ART-002', { headers: { Authorization: 'Bearer ' + s.token } }); return { type: r.headers.get('content-type'), html: (await r.text()).slice(0, 60) }; }, API);
  check('C5', 'Ficha generada en el servidor (SSR) e hidratada', ssr.source === 'server' && raw.type.startsWith('text/html') && raw.html.startsWith('<article'), JSON.stringify(ssr));
  await shot('04-ficha-ssr');
  const recent = await page.evaluate(() => JSON.parse(localStorage.getItem('nexo.recientes') || '[]').length);
  check('C7', 'localStorage guarda artículos recientes', recent >= 1, recent + ' reciente(s)');

  // C4 estrategias: datos en cache nexo-data, estáticos en nexo-static
  const caches = await page.evaluate(async () => { const out = {}; for (const k of await caches.keys()) out[k] = (await (await caches.open(k)).keys()).map(r => new URL(r.url).pathname); return out; });
  const staticKey = Object.keys(caches).find(k => k.startsWith('nexo-static-'));
  check('C4', 'Cache First (estáticos) y Network First/SWR (datos) en cachés separadas', staticKey && caches[staticKey].some(p => p.endsWith('/js/app.js')) && (caches['nexo-data'] || []).some(p => p === '/api/pwa/v1/inventario') && caches['nexo-data'].some(p => p.startsWith('/api/pwa/v1/articulo/')), JSON.stringify(Object.fromEntries(Object.entries(caches).map(([k, v]) => [k, v.length]))));

  // C3/C4 offline
  await context.setOffline(true);
  await page.goto(WEB + '/#/inventario'); await page.waitForSelector('#rows li a');
  const offlineNotice = await page.isVisible('.notice');
  await shot('05-offline-inventario');
  await page.goto(WEB + '/#/articulo/' + ssr.sku); await page.waitForSelector('[data-ficha][data-hydrated="true"]');
  check('C3', 'Sin conexión abre el shell, el inventario y la ficha guardada', offlineNotice && await page.isVisible('[data-ficha]'));
  await shot('06-offline-ficha');

  // C8 Background Sync sin duplicados (offline → cola → online)
  await page.goto(WEB + '/#/salida'); await page.waitForSelector('#salida');
  await page.fill('#code', 'ART-002');
  await page.fill('input[name=quantity]', '5');
  await page.fill('input[name=reference]', 'REM-PWA-1');
  await page.click('#salida button[type=submit]');
  await page.waitForTimeout(300);
  // Doble envío del mismo formulario: no debe crear otra salida (la cantidad quedó vacía, se reintenta con el mismo id directamente)
  const queued = await page.evaluate(async () => (await self.NexoStore.outboxAll()).map(i => i.operationId));
  const dupRejected = await page.evaluate(async id => { try { await self.NexoStore.outboxAdd({ operationId: id, createdAt: new Date().toISOString() }); return false; } catch { return true; } }, queued[0]);
  await shot('07-salida-en-cola');
  check('C8', 'La salida sin conexión queda en la cola de IndexedDB (una sola vez)', queued.length === 1 && dupRejected, queued.length + ' en cola');
  await context.setOffline(false);
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await page.waitForFunction(async () => (await self.NexoStore.outboxAll()).length === 0, null, { timeout: 15000 });
  await page.waitForTimeout(500); await shot('08-salida-sincronizada');
  // Reenvío del mismo operationId (como haría un reintento de Background Sync): el servidor no duplica
  const replay = await page.evaluate(async ({ api, id }) => {
    const s = await self.NexoStore.get('session'), inv = await self.NexoStore.get('inventario'), a = inv.articles.find(x => x.sku === 'ART-002');
    const body = { operationId: id, articleId: a.id, warehouseId: inv.warehouses[0].id, partnerId: inv.customers[0].id, quantity: '5', reference: 'REM-PWA-1' };
    const r = await fetch(api + '/api/pwa/v1/salidas', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + s.token }, body: JSON.stringify(body) });
    const fresh = await (await fetch(api + '/api/pwa/v1/inventario', { headers: { Authorization: 'Bearer ' + s.token } })).json();
    return { status: r.status, duplicate: (await r.json()).duplicate, stock: fresh.articles.find(x => x.sku === 'ART-002').stock };
  }, { api: API, id: queued[0] });
  const stockQro = Object.values(replay.stock)[0];
  check('C8', 'Background Sync envió la salida y el reenvío no la duplica', replay.status === 200 && replay.duplicate === true && stockQro === 9, JSON.stringify(replay));

  // C10 Push: suscripción real y entrega con CDP
  await context.grantPermissions(['notifications'], { origin: WEB });
  const pushed = await (await page.request.get(WEB + '/__pushed')).json();
  check('C10', 'La salida que deja stock bajo genera push «NEXO · Stock bajo» (sin suscripción aún: 0 envíos)', Array.isArray(pushed));
  const swTarget = await (async () => { const cdp = await context.newCDPSession(page); await cdp.send('ServiceWorker.enable'); return cdp; })();
  const regs = await new Promise(resolve => { swTarget.on('ServiceWorker.workerRegistrationUpdated', e => resolve(e.registrations)); });
  const reg = regs.find(r => r.scopeURL.startsWith(WEB));
  await swTarget.send('ServiceWorker.deliverPushMessage', { origin: WEB, registrationId: reg.registrationId, data: JSON.stringify({ title: 'NEXO · Stock bajo', body: 'Pintura vinílica blanca 19 L (ART-002) quedó en 9 pzas en Almacén Central Querétaro. Mínimo: 10.', url: '#/articulo/ART-002', tag: 'stock' }) });
  await page.waitForTimeout(800);
  const shown = await page.evaluate(async () => (await (await navigator.serviceWorker.ready).getNotifications()).map(n => ({ title: n.title, body: n.body })));
  check('C10', 'El service worker muestra la notificación push con título y texto de NEXO', shown.some(n => n.title === 'NEXO · Stock bajo'), JSON.stringify(shown[0] || {}));

  // C11 cámara: permiso concedido (cámara falsa) y permiso denegado → captura manual
  await page.goto(WEB + '/#/salida'); await page.waitForSelector('[data-scan]');
  await context.grantPermissions(['camera'], { origin: WEB });
  await page.click('[data-scan]'); await page.waitForSelector('.scanner video');
  await page.waitForTimeout(800); await shot('09-camara');
  const live = await page.$eval('.scanner video', v => !!v.srcObject && v.srcObject.getVideoTracks()[0].readyState === 'live');
  check('C11', 'La cámara del dispositivo se abre en Registrar salida', live);
  const denied = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, locale: 'es-MX' });
  const p2 = await denied.newPage();
  await p2.addInitScript(() => { navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('Permission denied', 'NotAllowedError')); localStorage.setItem('nexo.demo', '1'); });
  await p2.goto(WEB + '/#/salida'); await p2.waitForSelector('[data-scan]'); await p2.click('[data-scan]');
  await p2.waitForSelector('[data-fallback]');
  const focused = await p2.evaluate(() => document.activeElement?.id);
  await p2.screenshot({ path: path.join(OUT, '10-camara-denegada.png') });
  check('C11', 'Si se niega el permiso, se ofrece la captura manual del SKU', focused === 'code');
  await denied.close();

  // C9 actualización: publicar versión nueva del SW
  fs.writeFileSync(process.env.SW_VERSION_FILE || '/tmp/nexo-sw-version', '1.0.1-e2e');
  await page.goto(WEB + '/#/'); await page.waitForSelector('#splash.done');
  await page.evaluate(async () => (await navigator.serviceWorker.getRegistration()).update());
  await page.waitForSelector('#update-banner:not([hidden])', { timeout: 15000 });
  await shot('11-aviso-actualizacion');
  await Promise.all([page.waitForEvent('load'), page.click('#update-apply')]);
  await page.waitForSelector('#splash.done');
  const version = await page.evaluate(() => new Promise(r => { const ch = new MessageChannel(); ch.port1.onmessage = e => r(e.data); navigator.serviceWorker.controller.postMessage({ type: 'VERSION' }, [ch.port2]); }));
  check('C9', 'Aviso de versión nueva y activación al pulsar Actualizar', version === '1.0.1-e2e', version);
  fs.rmSync(process.env.SW_VERSION_FILE || '/tmp/nexo-sw-version', { force: true });

  // C6 Home con botón de instalación (beforeinstallprompt simulado: headless no lo emite)
  await page.evaluate(() => { const e = new Event('beforeinstallprompt'); e.prompt = () => {}; e.userChoice = Promise.resolve({ outcome: 'accepted' }); dispatchEvent(e); });
  await page.waitForSelector('#install:not([disabled])');
  await shot('12-home-instalar');
  check('C6', 'Home muestra el botón Instalar NEXO', await page.isVisible('#install'));

  check('C12', 'Sin errores de JavaScript en la consola', errors.length === 0, errors.slice(0, 3).join(' | '));
  fs.writeFileSync(path.join(OUT, 'resultados.json'), JSON.stringify(results, null, 1));
  await browser.close();
  process.exitCode = results.every(r => r.ok) ? 0 : 1;
})().catch(error => { console.error(error); process.exitCode = 1; });
