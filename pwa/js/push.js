// Notificaciones push (C10): suscripción con la clave pública VAPID que entrega el servidor.
import { api, isDemo } from './api.js';
import { esc, toast } from './app.js';

const key = b64 => { const raw = atob((b64 + '='.repeat((4 - b64.length % 4) % 4)).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from(raw, c => c.charCodeAt(0)); };

export async function mountPush(card) {
  const supported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  const paint = async () => {
    let state = 'off', message = '';
    if (!supported) { state = 'na'; message = 'Este navegador no admite notificaciones push. En iPhone, instala NEXO en la pantalla de inicio primero.'; }
    else if (isDemo()) { state = 'na'; message = 'Las notificaciones push necesitan el servidor de NEXO; no están disponibles en la demostración.'; }
    else if (Notification.permission === 'denied') { state = 'na'; message = 'Bloqueaste las notificaciones. Actívalas en la configuración del sitio del navegador.'; }
    else if (await (await navigator.serviceWorker.ready).pushManager.getSubscription()) state = 'on';
    card.innerHTML = `<h2>Notificaciones</h2><p class="muted">${esc(message || (state === 'on' ? 'Recibirás «NEXO · Stock bajo» cuando una salida deje un artículo bajo su mínimo.' : 'Activa los avisos de stock bajo de tus almacenes.'))}</p>
      <div class="actions">${state === 'off' ? '<button class="btn primary" id="push-on" type="button">Activar notificaciones</button>' : ''}
      ${state === 'on' ? '<button class="btn" id="push-test" type="button">Enviar notificación de prueba</button><button class="btn" id="push-off" type="button">Desactivar</button>' : ''}</div>`;
    card.querySelector('#push-on')?.addEventListener('click', async () => {
      try {
        const { data } = await api('/push/clave');
        if (!data.enabled) return toast('El servidor aún no tiene configuradas las notificaciones.');
        if (await Notification.requestPermission() !== 'granted') { toast('Permiso de notificaciones no concedido.'); return paint(); }
        const reg = await navigator.serviceWorker.ready;
        const subscription = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key(data.publicKey) });
        await api('/push/suscripcion', { method: 'POST', body: { subscription: subscription.toJSON() } });
        toast('Notificaciones activadas.'); paint();
      } catch (e) { toast(e.message || 'No se pudieron activar las notificaciones.'); }
    });
    card.querySelector('#push-test')?.addEventListener('click', async () => {
      try { const { data } = await api('/push/prueba', { method: 'POST', body: {} }); toast(data.sent ? 'Notificación enviada.' : 'No hay suscripciones activas.'); }
      catch (e) { toast(e.message); }
    });
    card.querySelector('#push-off')?.addEventListener('click', async () => {
      const sub = await (await navigator.serviceWorker.ready).pushManager.getSubscription();
      if (sub) { await api('/push/suscripcion', { method: 'DELETE', body: { endpoint: sub.endpoint } }).catch(() => {}); await sub.unsubscribe(); }
      toast('Notificaciones desactivadas.'); paint();
    });
  };
  await paint();
}
