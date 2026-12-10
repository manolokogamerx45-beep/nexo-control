// Almacenamiento local de NEXO (C7). Script clásico compartido por la página y el service worker
// (importScripts), porque la sincronización en segundo plano necesita el token y la cola de salidas.
//  - IndexedDB "nexo-pwa": kv (sesión, copia del inventario) y outbox (salidas pendientes de enviar).
//  - localStorage solo guarda preferencias no sensibles (ver js/prefs.js).
(function (root) {
  'use strict';
  var DB = 'nexo-pwa', VERSION = 1, opening = null;
  function open() {
    if (opening) return opening;
    opening = new Promise(function (resolve, reject) {
      var req = indexedDB.open(DB, VERSION);
      req.onupgradeneeded = function () {
        var db = req.result;
        if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv');
        if (!db.objectStoreNames.contains('outbox')) db.createObjectStore('outbox', { keyPath: 'operationId' }).createIndex('createdAt', 'createdAt');
      };
      req.onsuccess = function () { req.result.onversionchange = function () { req.result.close(); opening = null; }; resolve(req.result); };
      req.onerror = function () { opening = null; reject(req.error); };
    });
    return opening;
  }
  function tx(store, mode, fn) {
    return open().then(function (db) {
      return new Promise(function (resolve, reject) {
        var t = db.transaction(store, mode), s = t.objectStore(store), out = fn(s);
        t.oncomplete = function () { resolve(out && 'result' in out ? out.result : undefined); };
        t.onerror = t.onabort = function () { reject(t.error); };
      });
    });
  }
  root.NexoStore = {
    get: function (key) { return tx('kv', 'readonly', function (s) { return s.get(key); }); },
    set: function (key, value) { return tx('kv', 'readwrite', function (s) { s.put(value, key); }); },
    del: function (key) { return tx('kv', 'readwrite', function (s) { s.delete(key); }); },
    // add() falla si el operationId ya existe: la misma salida no puede quedar dos veces en la cola.
    outboxAdd: function (item) { return tx('outbox', 'readwrite', function (s) { s.add(item); }); },
    outboxPut: function (item) { return tx('outbox', 'readwrite', function (s) { s.put(item); }); },
    outboxAll: function () { return tx('outbox', 'readonly', function (s) { return s.index('createdAt').getAll(); }); },
    outboxDelete: function (id) { return tx('outbox', 'readwrite', function (s) { s.delete(id); }); },
    clear: function () { return Promise.all([tx('kv', 'readwrite', function (s) { s.clear(); }), tx('outbox', 'readwrite', function (s) { s.clear(); })]); }
  };
})(typeof self !== 'undefined' ? self : this);
