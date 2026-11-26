# Cocoteo FM

Emisora web en español con reproductor, visualizador Web Audio, chat y peticiones musicales. La publicación inicial mantiene la cabina fuera del aire hasta configurar una señal.

## Ejecutar en local

Requiere Node.js 22.13 o superior. Desde este directorio, instala las dependencias, compila y aplica la migración en la primera instalación.

```powershell
npm.cmd run install:ci
npm.cmd run build
node --import ./scripts/sites-env.mjs ./node_modules/wrangler/bin/wrangler.js d1 execute DB --local --config dist/server/wrangler.json --persist-to .wrangler/state --file drizzle/0000_nervous_blue_shield.sql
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

## Material gráfico

Fondo, logotipo y carátula de Cocoteo FM procedentes de [Rockstar Games](https://www.rockstargames.com/VI/music). Las tres portadas enlazan a las secciones oficiales de [ilustraciones](https://www.rockstargames.com/VI/media/artwork-wallpapers), [capturas](https://www.rockstargames.com/VI/media/screenshots) y [música](https://www.rockstargames.com/VI/music). La licencia de DM Sans se incluye en `public/fonts/OFL.txt`.

