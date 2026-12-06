// Envío de la cola de salidas (C8). Script clásico compartido: lo usa el service worker en el evento
// "sync" (Background Sync) y la página como respaldo en navegadores sin SyncManager (Safari, Firefox).
// Sin duplicados: cada salida tiene un operationId fijo desde que se captura; IndexedDB no admite dos
// registros con el mismo id y el servidor aplica cada operationId una sola vez aunque llegue repetido.
(function (root) {
  'use strict';
  var running = null;
  function broadcast(message) { try { var ch = new BroadcastChannel('nexo-sync'); ch.postMessage(message); ch.close(); } catch (e) { /* sin BroadcastChannel */ } }

  // Modo demostración: el "servidor" es IndexedDB. Aplica PEPS sobre la copia local y recuerda los ids aplicados.
  function applyDemo(item) {
    var S = root.NexoStore;
    return Promise.all([S.get('demo-inventario'), S.get('demo-fichas'), S.get('demo-aplicadas')]).then(function (r) {
      var inv = r[0], fichas = r[1], applied = r[2] || [];
      if (applied.indexOf(item.operationId) >= 0) return { duplicate: true, lots: [] };
      var p = item.payload, art = inv.articles.find(function (a) { return a.id === p.articleId; });
      var qty = Number(p.quantity), left = qty, used = [];
      if (!art || !(qty > 0) || (art.stock[p.warehouseId] || 0) < qty) { var e = new Error('Existencias disponibles insuficientes.'); e.reject = true; throw e; }
      var lots = fichas[art.sku].lots.filter(function (l) { return l.warehouseId === p.warehouseId && l.available > 0; })
        .sort(function (a, b) { return a.receivedAt.localeCompare(b.receivedAt); });
      lots.forEach(function (l) { if (!left) return; var n = Math.min(left, l.available); l.available = Math.round((l.available - n) * 1000) / 1000; left = Math.round((left - n) * 1000) / 1000; used.push({ lot: l.lot, qty: n }); });
      art.stock[p.warehouseId] = Math.round((art.stock[p.warehouseId] - qty) * 1000) / 1000;
      art.total = Math.round((art.total - qty) * 1000) / 1000;
      art.low = Object.keys(art.minimum).some(function (w) { return (art.stock[w] || 0) < art.minimum[w]; });
      fichas[art.sku].movements.push({ at: new Date().toISOString(), type: 'Salida PEPS', qty: qty, warehouseId: p.warehouseId, reference: p.reference });
      applied.push(item.operationId);
      return Promise.all([S.set('demo-inventario', inv), S.set('demo-fichas', fichas), S.set('demo-aplicadas', applied)]).then(function () { return { duplicate: false, lots: used }; });
    });
  }

  function send(item, session) {
    if (item.demo) return applyDemo(item).then(function (r) { return { ok: true, data: r }; }, function (e) { if (e.reject) return { ok: false, status: 409, error: e.message }; throw e; });
    return fetch(root.NEXO_CONFIG.apiBase + '/api/pwa/v1/salidas', {
      method: 'POST', mode: 'cors', credentials: 'omit',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + (session && session.token) },
      body: JSON.stringify(Object.assign({ operationId: item.operationId }, item.payload))
    }).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (data) { return { ok: res.ok, status: res.status, data: data, error: data.error }; });
    });
  }

  function flush() {
    if (running) return running;
    var S = root.NexoStore, sent = 0, rejected = 0;
    running = Promise.all([S.outboxAll(), S.get('session')]).then(function (r) {
      var items = r[0].filter(function (i) { return i.status !== 'rechazada'; }), session = r[1];
      return items.reduce(function (chain, item) {
        return chain.then(function () {
          return send(item, session).then(function (res) {
            if (res.ok) { sent++; broadcast({ type: 'sent', operationId: item.operationId, duplicate: !!res.data.duplicate, lots: res.data.lots }); return S.outboxDelete(item.operationId); }
            // 401, 429 y 5xx se reintentan después; los demás errores son definitivos (p. ej. sin existencias).
            if (res.status === 401 || res.status === 429 || res.status >= 500) { var retry = new Error(res.error || 'Reintentar más tarde'); retry.retry = true; throw retry; }
            rejected++; item.status = 'rechazada'; item.error = res.error || 'El servidor rechazó la salida.';
            return S.outboxPut(item);
          });
        });
      }, Promise.resolve());
    }).then(function () {
      broadcast({ type: 'done', sent: sent, rejected: rejected });
      return { sent: sent, rejected: rejected };
    }, function (error) {
      broadcast({ type: 'done', sent: sent, rejected: rejected, error: error.message });
      throw error; // en el service worker, rechazar hace que el navegador reintente el sync más tarde.
    }).finally(function () { running = null; });
    return running;
  }
  root.NexoSync = { flush: flush, TAG: 'nexo-salidas' };
})(typeof self !== 'undefined' ? self : this);
