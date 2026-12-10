// Plantilla isomórfica de la Ficha del artículo.
// El servidor (Vercel) la usa para el SSR y el navegador la reutiliza solo en el modo demostración.
// Todo valor que viene de datos pasa por esc(); el estado viaja en un <script type="application/json">.
(function (root) {
  'use strict';
  var esc = function (v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var num = function (n) { return Number(n).toLocaleString('es-MX', { maximumFractionDigits: 3 }); };
  var date = function (iso, withTime) {
    if (!iso) return '—';
    var opts = withTime ? { dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/Mexico_City' } : { dateStyle: 'medium', timeZone: 'UTC' };
    return new Date(withTime || iso.length > 10 ? iso : iso + 'T00:00:00Z').toLocaleString('es-MX', opts);
  };
  function render(state) {
    var a = state.article, u = esc(a.unit);
    var stock = state.warehouses.map(function (w) {
      var low = w.minimum != null && w.qty < w.minimum;
      return '<tr><td>' + esc(w.name) + '</td><td class="num">' + num(w.qty) + ' ' + u + '</td><td class="num">' + (w.minimum == null ? '—' : num(w.minimum)) + '</td><td>' +
        (low ? '<span class="pill warn">Bajo mínimo</span>' : '<span class="pill">OK</span>') + '</td></tr>';
    }).join('');
    var lots = state.lots.map(function (l, i) {
      return '<tr><td>' + (i + 1) + '</td><td>' + esc(l.lot) + '</td><td>' + esc(l.warehouse) + '</td><td class="num">' + num(l.available) + '</td><td>' +
        esc(date(l.expiry)) + (l.expired ? ' <span class="pill danger">Caducado</span>' : '') + '</td><td>' + esc(l.location || '—') + '</td></tr>';
    }).join('') || '<tr><td colspan="6" class="muted">Sin lotes con existencia.</td></tr>';
    var moves = state.movements.map(function (m) {
      return '<li class="row"><span><strong>' + esc(m.type) + ' · ' + num(m.qty) + ' ' + u + '</strong><small>' + esc(m.warehouse) + ' · ' + esc(m.reference || 'Sin referencia') + '</small></span><small>' + esc(date(m.at, true)) + '</small></li>';
    }).join('') || '<li class="muted">Sin movimientos registrados.</li>';
    var json = JSON.stringify(state).replace(/</g, '\\u003c').replace(/[\u2028\u2029]/g, function (c) { return c === '\u2028' ? '\\u2028' : '\\u2029'; });
    return '<article class="ficha" data-ficha data-sku="' + esc(a.sku) + '" data-source="' + esc(state.source) + '">' +
      '<p class="muted">' + esc(state.company) + ' · SKU ' + esc(a.sku) + (a.barcode ? ' · Código ' + esc(a.barcode) : '') + '</p>' +
      '<h1>' + esc(a.name) + '</h1>' +
      '<p class="lead"><strong>' + num(state.total) + ' ' + u + '</strong> disponibles · <span data-age>' +
      (state.source === 'server' ? 'Generada en el servidor' : 'Generada en el navegador (demostración)') + ' el ' + esc(date(state.generatedAt, true)) + '</span></p>' +
      '<div class="actions"><a class="btn primary" href="#/salida?sku=' + encodeURIComponent(a.sku) + '">Registrar salida</a>' +
      '<button class="btn" type="button" data-action="refresh" disabled>Actualizar existencias</button>' +
      '<button class="btn" type="button" data-action="share" disabled>Compartir</button></div>' +
      '<section class="card"><h2>Existencias por almacén</h2><div class="table-wrap"><table><thead><tr><th>Almacén</th><th class="num">Disponible</th><th class="num">Mínimo</th><th>Estado</th></tr></thead><tbody>' + stock + '</tbody></table></div></section>' +
      '<section class="card"><h2>Lotes en orden PEPS</h2><p class="muted">La siguiente salida toma primero el lote 1.</p><div class="table-wrap"><table><thead><tr><th>#</th><th>Lote</th><th>Almacén</th><th class="num">Disp.</th><th>Caducidad</th><th>Ubicación</th></tr></thead><tbody>' + lots + '</tbody></table></div></section>' +
      '<section class="card"><h2>Últimos movimientos</h2><ul class="list">' + moves + '</ul></section>' +
      '<script type="application/json" data-ficha-state>' + json + '</script></article>';
  }
  var api = { render: render, esc: esc };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.NexoFicha = api;
})(typeof self !== 'undefined' ? self : this);
