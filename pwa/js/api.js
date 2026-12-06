// Acceso a la API de NEXO (Vercel). Sin apiBase, o si el usuario lo elige, se usa el modo demostración.
import './store.js';
import { prefs } from './prefs.js';
const store = self.NexoStore;
const BASE = self.NEXO_CONFIG.apiBase;
export const PREFIX = '/api/pwa/v1';
export const hasServer = () => !!BASE;
export const isDemo = () => !BASE || localStorage.getItem('nexo.demo') === '1';

// La sesión vive en IndexedDB: la página y el service worker (Background Sync) la leen de ahí.
let session = null;
export async function getSession() { session ??= (await store.get('session').catch(() => null)) || { token: '', user: null }; return session; }
export async function setSession(next) { session = next; if (next.token) await store.set('session', next); else await store.del('session'); }

export class ApiError extends Error { constructor(message, status) { super(message); this.status = status; } }

export async function api(path, { method = 'GET', body, accept = 'application/json' } = {}) {
  const { token } = await getSession();
  let response;
  try {
    response = await fetch(BASE + PREFIX + path, {
      method, mode: 'cors', credentials: 'omit',
      headers: { Accept: accept, ...(token ? { Authorization: 'Bearer ' + token } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined
    });
  } catch { throw new ApiError('Sin conexión con el servidor de NEXO.', 0); }
  if (response.status === 401 && path !== '/sesion') { await setSession({ token: '', user: null }); location.hash = '#/'; }
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw new ApiError(data.error || 'El servidor respondió con un error (' + response.status + ').', response.status);
  }
  return { response, data: accept === 'application/json' ? await response.json() : await response.text() };
}

let demoData;
export async function demo() {
  if (!demoData) {
    const response = await fetch('demo-data.json');
    demoData = { data: await response.json(), cached: response.headers.get('X-Nexo-Cache') };
  }
  return demoData;
}

export async function login(email, password) {
  const { data } = await api('/sesion', { method: 'POST', body: { email, password } });
  await setSession({ token: data.token, user: data.user });
  localStorage.removeItem('nexo.demo');
  return data.user;
}
export async function logout() {
  if (!isDemo()) await api('/sesion', { method: 'DELETE' }).catch(() => {});
  // Privacidad: al salir se borran la copia local, la cola, las respuestas guardadas y las preferencias.
  await store.clear();
  if ('caches' in self) await caches.delete('nexo-data');
  session = { token: '', user: null };
  prefs.clear();
}
export const pending = () => store.outboxAll();

// Inventario (CSR): Network First en el service worker; aquí solo se pide y se informa si vino de la copia.
// Si la red y la caché del service worker fallan, se usa la última copia de IndexedDB.
export async function inventory() {
  if (isDemo()) {
    const saved = await store.get('demo-inventario');
    if (saved) return { data: saved, cached: false };
    const d = await demo(); await store.set('demo-inventario', d.data.inventario);
    return { data: d.data.inventario, cached: !!d.cached };
  }
  try {
    const { response, data } = await api('/inventario');
    await store.set('inventario', data);
    return { data, cached: !!response.headers.get('X-Nexo-Cache') };
  } catch (error) {
    const saved = error.status === 0 && await store.get('inventario');
    if (saved) return { data: saved, cached: true };
    throw error;
  }
}
