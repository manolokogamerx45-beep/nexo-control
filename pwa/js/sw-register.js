// Registro del service worker y aviso de versión nueva (C9).
// El SW nuevo queda en espera (no hace skipWaiting solo); el usuario decide cuándo actualizar
// para no cambiar el código a mitad de una captura.
export async function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return null;
  const reg = await navigator.serviceWorker.register('./sw.js', { scope: './', updateViaCache: 'none' });
  const banner = document.getElementById('update-banner');
  let accepted = false;
  const offer = worker => {
    if (!worker || !navigator.serviceWorker.controller) return; // primera instalación: no hay nada que actualizar
    banner.hidden = false;
    document.getElementById('update-apply').onclick = () => { accepted = true; banner.querySelector('button').disabled = true; worker.postMessage({ type: 'SKIP_WAITING' }); };
  };
  if (reg.waiting) offer(reg.waiting);
  reg.addEventListener('updatefound', () => {
    const worker = reg.installing;
    worker?.addEventListener('statechange', () => { if (worker.state === 'installed') offer(worker); });
  });
  // Solo se recarga cuando el usuario aceptó la versión nueva; la primera instalación (clients.claim) no recarga.
  let reloading = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (accepted && !reloading) { reloading = true; location.reload(); } });
  // Buscar versiones nuevas al volver a la app y cada hora.
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') reg.update().catch(() => {}); });
  setInterval(() => reg.update().catch(() => {}), 60 * 60 * 1000);
  return reg;
}
