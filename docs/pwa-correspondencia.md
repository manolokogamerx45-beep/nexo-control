# NEXO como PWA · tabla de correspondencia (C1–C12)

| Característica | Pantalla / módulo de NEXO que la cumple |
| --- | --- |
| C1 App shell y repositorio | Encabezado, navegación inferior y contenedor de vistas en `pwa/index.html`; repositorio `nexo-control`, carpeta `pwa/` |
| C2 Manifiesto instalable | `pwa/manifest.webmanifest`: `standalone`, íconos 192 y 512, `background_color` igual al fondo del Splash |
| C3 Service worker y offline | `pwa/sw.js`: precarga del shell; Inventario y fichas visitadas abren sin conexión |
| C4 Estrategias de caché | Cache First para estáticos; Network First para el inventario; Stale-While-Revalidate para la ficha |
| C5 CSR y SSR hidratada | Inventario (CSR) y Ficha del artículo `/articulo/:sku` (SSR en Vercel + hidratación) |
| C6 Splash y Home | Splash con logotipo NEXO; Home con botón **Instalar NEXO** |
| C7 IndexedDB y localStorage | IndexedDB: inventario, sesión y cola de salidas; localStorage: preferencias y artículos recientes |
| C8 Background Sync | Registrar salida PEPS sin conexión; cada salida lleva un identificador único y el servidor la aplica una sola vez |
| C9 Actualización del SW | Aviso «Hay una versión nueva de NEXO» con botón **Actualizar** |
| C10 Push | «NEXO · Stock bajo» cuando una salida deja un artículo bajo su mínimo, y notificación de prueba |
| C11 Elemento físico | Cámara para escanear el código de barras o SKU en Registrar salida; si se niega el permiso, captura manual del SKU |
| C12 Pruebas y publicación | Pruebas automáticas (`npm test`), prueba E2E con navegador, GitHub Pages + Vercel |
