# NEXO PWA · cliente para GitHub Pages

Aplicación Web Progresiva de **JIDE NEXO** (control de inventario). Es un cliente
estático, sin paso de compilación, que se publica en **GitHub Pages** y consume la
API de NEXO publicada en **Vercel** (`/api/pwa/v1/*`), que además genera la ficha
SSR del artículo, aplica las salidas sincronizadas y envía las notificaciones push.

| Vista | Ruta | Tipo |
| --- | --- | --- |
| Splash | al abrir | Pantalla de arranque con el color de fondo del manifiesto |
| Home | `#/` | Acceso, estado de conexión y botón **Instalar NEXO** |
| Inventario | `#/inventario` | CSR (se pinta en el navegador con datos JSON) |
| Ficha del artículo | `#/articulo/:sku` | SSR en el servidor + hidratación en el cliente |
| Registrar salida PEPS | `#/salida` | Formulario con escáner de cámara y cola offline |

## Configuración

`config.js` contiene **solo valores públicos**: la URL base de la API. Si queda
vacía, la app funciona en *modo demostración* con `demo-data.json`.
Las claves privadas (cuenta de servicio de Firestore, `VAPID_PRIVATE_KEY`) viven
únicamente en las variables de entorno de Vercel.

## Ejecutar en local

```bash
npm start                      # API en http://127.0.0.1:4173 (ver .env.example)
npx http-server pwa -p 8080    # o cualquier servidor estático
```
