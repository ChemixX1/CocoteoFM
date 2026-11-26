# Cocoteo FM

Emisora web en español con reproductor, visualizador Web Audio, chat y peticiones musicales. La publicación inicial mantiene la cabina fuera del aire hasta configurar una señal.

## Ejecutar en local

Requiere Node.js 22.13 o superior. Desde este directorio, instala las dependencias, compila y aplica la migración en la primera instalación.

```powershell
npm.cmd run install:ci
npm.cmd run build
node --import ./scripts/sites-env.mjs ./node_modules/wrangler/bin/wrangler.js d1 execute DB --local --config dist/server/wrangler.json --persist-to .wrangler/state --file drizzle/0000_nervous_blue_shield.sql
node --import ./scripts/sites-env.mjs ./node_modules/wrangler/bin/wrangler.js d1 execute DB --local --config dist/server/wrangler.json --persist-to .wrangler/state --file drizzle/0001_request_payments.sql
npm.cmd start
```

El servidor muestra la URL local en la terminal. Usa `npm.cmd run dev` durante la edición. La publicación en Sites aplica las migraciones a su propia base D1.

## Conectar la radio

Configura estas variables en el entorno del Worker cuando dispongas de una emisión. La página consulta la configuración cada 20 segundos.

- `RADIO_STREAM_URL` — URL HTTPS pública del flujo continuo MP3 o AAC, compatible con el elemento audio y con CORS habilitado para el origen de esta web. El analizador utiliza las muestras reales del audio.
- `RADIO_NOW_PLAYING_URL` — endpoint HTTPS opcional de AzuraCast para la emisora, por ejemplo `/api/nowplaying/estacion`. Se leen `now_playing.song.title`, `artist` y `art`.

El indicador EN VIVO comienza con el evento de reproducción del navegador. El contador mide navegadores que reproducen la señal desde esta web. Las pestañas del mismo navegador comparten un identificador de visitante. Una conexión sin latidos caduca en 45 segundos.

## Chat y peticiones

El servidor conserva los mensajes y las peticiones en D1 y transmite actualizaciones por Server-Sent Events. La interfaz muestra los últimos 80 elementos de cada sección. Los visitantes pueden cambiar su alias desde el compositor. Las peticiones llegan al listado compartido de la cabina y la selección musical queda en manos del operador.

### Pagos de peticiones

PayPal cobra 1 USD. El servidor crea un enlace de checkout para la canción y comprueba la notificación IPN con PayPal antes de publicarla. El enlace incluye la URL de notificación del sitio en `/api/payments/ipn`. Una confirmación real requiere que PayPal pueda alcanzar esa ruta por HTTPS. Para pruebas con PayPal Sandbox, configura `PAYPAL_SANDBOX=1` y `PAYPAL_BUSINESS` con el correo principal de la cuenta comercial de prueba. En producción, `PAYPAL_BUSINESS` permite configurar el correo receptor.

Yape (S/ 4.00) y Binance (1 USDT) aceptan comprobantes de hasta 10 MB. En Binance, el oyente puede abrir la solicitud por 1 USDT, escanear el QR de Binance Pay o hacer el depósito de USDT por Solana.

Para revisar los ingresos, abre `/api/payments/review` con el usuario `cabina` y la contraseña de servidor `PAYMENT_REVIEW_PASSWORD`. En desarrollo con Vite se lee de `.dev.vars` en este directorio. Para iniciar el Worker compilado con las mismas credenciales, ejecuta `npm.cmd start -- --env-file (Resolve-Path .dev.vars).Path` desde PowerShell. Para Next.js se configura en el entorno del servidor. La cola permanece cerrada hasta que se configura esa contraseña.

Descarga el comprobante, coteja el importe y el destinatario con el movimiento recibido en Yape o Binance e introduce su referencia para confirmar. Si el ingreso no coincide, rechaza el archivo para que el oyente pueda corregirlo. La aprobación publica la canción y activa el agradecimiento en la pantalla del oyente. El servidor elimina el archivo revisado al aprobarlo o rechazarlo.

## Material gráfico

Fondo, logotipo y carátula de Cocoteo FM procedentes de [Rockstar Games](https://www.rockstargames.com/VI/music). Las tres portadas enlazan a las secciones oficiales de [ilustraciones](https://www.rockstargames.com/VI/media/artwork-wallpapers), [capturas](https://www.rockstargames.com/VI/media/screenshots) y [música](https://www.rockstargames.com/VI/music). La licencia de DM Sans se incluye en `public/fonts/OFL.txt`.

