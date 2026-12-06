// Acceso a la API de NEXO (Vercel). Sin apiBase, o si el usuario lo elige, se usa el modo demostración.
const BASE = self.NEXO_CONFIG.apiBase;
export const PREFIX = '/api/pwa/v1';
export const hasServer = () => !!BASE;
export const isDemo = () => !BASE || localStorage.getItem('nexo.demo') === '1';

let session = { token: sessionStorage.getItem('nexo.token') || '', user: null };
export const getSession = async () => session;
export async function setSession(next) { session = next; sessionStorage.setItem('nexo.token', next.token || ''); }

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
  await setSession({ token: '', user: null });
  localStorage.removeItem('nexo.demo');
}

// Inventario (CSR): Network First en el service worker; aquí solo se pide y se informa si vino de la copia.
export async function inventory() {
  if (isDemo()) { const d = await demo(); return { data: d.data.inventario, cached: !!d.cached }; }
  const { response, data } = await api('/inventario');
  return { data, cached: !!response.headers.get('X-Nexo-Cache') };
}
