// Preferencias en localStorage (C7): datos pequeños y no sensibles que sobreviven entre visitas.
const read = (key, fallback) => { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } };
export const prefs = {
  get warehouse() { return localStorage.getItem('nexo.almacen') || ''; },
  set warehouse(id) { localStorage.setItem('nexo.almacen', id); },
  get recent() { return read('nexo.recientes', []); },
  addRecent(item) {
    const list = [item, ...this.recent.filter(x => x.sku !== item.sku)].slice(0, 5);
    localStorage.setItem('nexo.recientes', JSON.stringify(list));
  },
  clear() { ['nexo.almacen', 'nexo.recientes', 'nexo.demo'].forEach(k => localStorage.removeItem(k)); }
};
