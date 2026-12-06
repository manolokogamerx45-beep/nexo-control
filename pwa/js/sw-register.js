// Registro del service worker. El scope es la carpeta de la app (funciona en GitHub Pages).
export async function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return null;
  return navigator.serviceWorker.register('./sw.js', { scope: './' });
}
