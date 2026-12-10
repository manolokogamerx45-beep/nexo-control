import { esc, toast } from './app.js';
import { mountInstall } from './install.js';
import { mountPush } from './push.js';
import { hasServer, isDemo, getSession, login, logout, pending } from './api.js';
import { prefs } from './prefs.js';

export async function home(root) {
  const { token, user } = await getSession();
  const signed = isDemo() || !!token;
  root.innerHTML = `
    <h1>Bienvenido a NEXO</h1>
    <p class="lead">Consulta existencias, abre la ficha de cada artículo y registra salidas PEPS desde tu teléfono, incluso sin conexión.</p>
    <div class="grid two">
      <section class="card" id="access">${signed ? `
        <h2>${isDemo() ? 'Modo demostración' : 'Sesión iniciada'}</h2>
        <p class="muted">${isDemo() ? 'Datos de ejemplo guardados en este dispositivo.' : esc(user?.name || 'Usuario de NEXO')}</p>
        <div class="actions"><a class="btn primary" href="#/inventario">Ver inventario</a><a class="btn" href="#/salida">Registrar salida</a>
        <button class="btn" id="logout" type="button">${isDemo() ? 'Salir de la demostración' : 'Cerrar sesión'}</button></div>` : `
        <h2>Iniciar sesión</h2>
        <form id="login" novalidate>
          <label class="field">Correo<input name="email" type="email" autocomplete="username" required></label>
          <label class="field">Contraseña<input name="password" type="password" autocomplete="current-password" required minlength="12"></label>
          <p class="error" id="login-error" hidden></p>
          <div class="actions"><button class="btn primary" type="submit">Entrar</button>
          <button class="btn" id="use-demo" type="button">Usar datos de demostración</button></div>
        </form>`}
      </section>
      <section class="card" id="install-card"></section>
      ${signed ? '<section class="card" id="push-card"></section>' : ''}
    </div>
    ${signed && prefs.recent.length ? `<section class="card"><h2>Vistos recientemente</h2><ul class="list">${prefs.recent.map(r =>
      `<li><a class="row" href="#/articulo/${encodeURIComponent(r.sku)}"><span><strong>${esc(r.name)}</strong><small>${esc(r.sku)}</small></span></a></li>`).join('')}</ul></section>` : ''}
    <p class="muted">NEXO PWA versión ${esc(self.NEXO_CONFIG.version)}${hasServer() ? '' : ' · sin servidor configurado'}</p>`;
  mountInstall(root.querySelector('#install-card'));
  if (signed) mountPush(root.querySelector('#push-card')).catch(() => {});
  root.querySelector('#logout')?.addEventListener('click', async () => {
    const queued = (await pending()).length;
    if (queued && !confirm(`Hay ${queued} salida(s) sin enviar. Si sales se perderán. ¿Salir de todos modos?`)) return;
    await logout(); toast('Sesión cerrada y datos locales borrados.'); home(root);
  });
  root.querySelector('#use-demo')?.addEventListener('click', () => { localStorage.setItem('nexo.demo', '1'); home(root); });
  const form = root.querySelector('#login');
  form?.addEventListener('submit', async event => {
    event.preventDefault();
    const error = root.querySelector('#login-error'), data = new FormData(form);
    error.hidden = true;
    if (!hasServer()) { error.textContent = 'Esta copia no tiene servidor configurado; usa la demostración.'; error.hidden = false; return; }
    try { const u = await login(String(data.get('email')), String(data.get('password'))); toast('Hola, ' + u.name + '.'); location.hash = '#/inventario'; }
    catch (e) { error.textContent = e.message; error.hidden = false; }
  });
}
