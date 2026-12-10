// Elemento físico del dispositivo (C11): cámara trasera para leer el código de barras o el SKU.
// Alternativas: si se niega el permiso, no hay cámara o el navegador no tiene BarcodeDetector,
// la captura manual del SKU sigue disponible y recibe el foco.
import { esc, toast } from './app.js';

const FORMATS = ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'code_39', 'qr_code'];

export function mountScanner(slot, input) {
  let stream = null, timer = null;
  const stop = () => { clearInterval(timer); timer = null; stream?.getTracks().forEach(t => t.stop()); stream = null; };
  const manual = message => {
    stop();
    slot.innerHTML = `<p class="notice" data-fallback>${esc(message)}</p><div class="actions"><button class="btn small" type="button" data-retry>Intentar con la cámara</button></div>`;
    slot.querySelector('[data-retry]').onclick = start;
    input.focus();
  };
  const idle = () => {
    const denied = localStorage.getItem('nexo.camara') === 'denegada';
    slot.innerHTML = `<div class="actions"><button class="btn lime" type="button" data-scan>Escanear con la cámara</button></div>
      ${denied ? '<p class="muted">La última vez no se permitió la cámara; puedes escribir el SKU.</p>' : ''}`;
    slot.querySelector('[data-scan]').onclick = start;
  };
  async function start() {
    if (!navigator.mediaDevices?.getUserMedia) return manual('Este dispositivo no tiene una cámara disponible. Escribe el SKU.');
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false });
      localStorage.setItem('nexo.camara', 'permitida');
    } catch (error) {
      if (error.name === 'NotAllowedError' || error.name === 'SecurityError') {
        localStorage.setItem('nexo.camara', 'denegada');
        return manual('No se dio permiso para usar la cámara. Escribe el SKU o el código de barras en el campo de abajo.');
      }
      return manual('No se pudo abrir la cámara (' + error.name + '). Escribe el SKU.');
    }
    slot.innerHTML = `<div class="scanner"><video playsinline muted autoplay></video><div class="aim"></div></div>
      <p class="muted" data-status>Apunta al código de barras…</p><div class="actions"><button class="btn small" type="button" data-stop>Cerrar cámara</button></div>`;
    const video = slot.querySelector('video'), status = slot.querySelector('[data-status]');
    video.srcObject = stream;
    slot.querySelector('[data-stop]').onclick = () => { stop(); idle(); };
    if (!('BarcodeDetector' in window)) { status.textContent = 'Este navegador no reconoce códigos automáticamente. Escribe el SKU que ves en la etiqueta.'; return; }
    const supported = await BarcodeDetector.getSupportedFormats().catch(() => FORMATS);
    const detector = new BarcodeDetector({ formats: FORMATS.filter(f => supported.includes(f)) });
    timer = setInterval(async () => {
      if (video.readyState < 2) return;
      const [code] = await detector.detect(video).catch(() => []);
      if (!code) return;
      input.value = code.rawValue.trim().toUpperCase();
      input.dispatchEvent(new Event('input'));
      navigator.vibrate?.(120); // respuesta háptica, otro elemento físico
      toast('Código leído: ' + input.value);
      stop(); idle();
    }, 250);
  }
  addEventListener('hashchange', stop, { once: true });
  idle();
  return { start, stop };
}
