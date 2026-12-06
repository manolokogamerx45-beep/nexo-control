// Botón de instalación (C6). Chrome/Edge/Android emiten beforeinstallprompt; Safari (iOS) no,
// así que ahí se muestran las instrucciones de «Agregar a inicio».
let deferred = null;
const listeners = new Set();
const notify = () => listeners.forEach(fn => fn());

export const installed = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

export function watchInstall() {
  addEventListener('beforeinstallprompt', event => { event.preventDefault(); deferred = event; notify(); });
  addEventListener('appinstalled', () => { deferred = null; localStorage.setItem('nexo.installed', new Date().toISOString()); notify(); });
}

export function mountInstall(card) {
  const paint = () => {
    if (!document.contains(card)) return listeners.delete(paint);
    const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
    card.innerHTML = '<h2>Instala NEXO</h2>' + (installed()
      ? '<p class="muted">Estás usando NEXO como app instalada.</p>'
      : deferred
        ? '<p class="muted">Ábrela desde tu pantalla de inicio, a pantalla completa y sin conexión.</p><button class="btn lime" id="install" type="button">Instalar NEXO</button>'
        : ios
          ? '<p class="muted">En Safari toca <strong>Compartir</strong> y luego <strong>Agregar a inicio</strong>.</p>'
          : '<p class="muted">El botón <strong>Instalar NEXO</strong> aparece cuando el navegador permite instalarla (Chrome, Edge o Android). También puedes usar el menú del navegador → <em>Instalar app</em>.</p><button class="btn lime" id="install" type="button" disabled>Instalar NEXO</button>');
    card.querySelector('#install:not([disabled])')?.addEventListener('click', async () => {
      const prompt = deferred; deferred = null;
      prompt.prompt();
      await prompt.userChoice; paint();
    });
  };
  listeners.add(paint); paint();
}
