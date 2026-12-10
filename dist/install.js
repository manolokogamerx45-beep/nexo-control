// Nexo: aviso «Instalar Nexo» para instalar el sistema completo como app (PWA).
// - Chrome, Edge y Android: botón que abre la ventana de instalación del navegador (beforeinstallprompt).
// - iPhone/iPad: instrucciones de Safari (Compartir → Agregar a inicio), porque iOS no tiene ese evento.
// - Navegadores dentro de WhatsApp, Facebook, Instagram, etc.: pide abrir el link en Chrome o Safari.
// - Otros navegadores móviles: indica la opción del menú.
// No aparece si Nexo ya se abrió como app instalada, y «Ahora no» lo oculta por 7 días en este navegador.
'use strict';
(() => {
  const KEY = 'nexo.install.dismissed', WEEK = 7 * 24 * 60 * 60 * 1000;
  const ua = navigator.userAgent || '';
  const standalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  const ios = /iphone|ipad|ipod/i.test(ua) || (/macintosh/i.test(ua) && navigator.maxTouchPoints > 1);
  const inApp = /FBAN|FBAV|Instagram|WhatsApp|Line\/|Snapchat|TikTok|; wv\)/i.test(ua);
  const mobile = /android|iphone|ipad|ipod|mobile/i.test(ua) || ios;
  const dismissed = () => { try { return Date.now() - Number(localStorage.getItem(KEY) || 0) < WEEK; } catch { return false; } };
  let deferred = null, banner = null;

  const ICON = '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12"/><path d="m7 10 5 5 5-5"/><path d="M5 21h14"/></svg>';

  function hide() { banner?.remove(); banner = null; }
  function show(message, withButton) {
    if (standalone() || dismissed() || !document.body) return;
    hide();
    banner = document.createElement('section');
    banner.className = 'install-banner';
    banner.setAttribute('role', 'region');
    banner.setAttribute('aria-label', 'Instalar Nexo');
    banner.innerHTML = `<span class="install-icon">${ICON}</span><div class="install-text"><strong>Instala Nexo</strong><span>${message}</span></div><div class="install-actions">${withButton ? '<button type="button" class="button primary install-now">Instalar</button>' : ''}<button type="button" class="button install-later">Ahora no</button></div>`;
    banner.querySelector('.install-later').addEventListener('click', () => { try { localStorage.setItem(KEY, String(Date.now())); } catch {} hide(); });
    banner.querySelector('.install-now')?.addEventListener('click', async () => {
      const prompt = deferred; deferred = null; if (!prompt) return hide();
      prompt.prompt();
      try { await prompt.userChoice; } catch {}
      hide();
    });
    document.body.append(banner);
  }

  addEventListener('beforeinstallprompt', event => {
    event.preventDefault();
    deferred = event;
    show('Ábrela desde tu pantalla de inicio, a pantalla completa y aunque no haya internet.', true);
  });
  addEventListener('appinstalled', () => { deferred = null; hide(); });

  function fallback() {
    if (deferred || banner || standalone()) return;
    if (inApp) return show('Para instalarla, abre este link en <strong>Chrome</strong> o <strong>Safari</strong>: toca ⋮ o … y elige «Abrir en el navegador».', false);
    if (ios) return show('En Safari toca <strong>Compartir</strong> <span aria-hidden="true">⬆</span> y luego <strong>Agregar a inicio</strong>.', false);
    if (mobile) return show('Abre el menú del navegador <strong>⋮</strong> y elige <strong>Instalar app</strong> o <strong>Agregar a pantalla principal</strong>.', false);
  }
  // Give Chrome time to fire beforeinstallprompt before falling back to instructions.
  const start = () => setTimeout(fallback, 3500);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
