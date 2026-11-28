# Cocoteo FM

**Versión 1.4** — Emisora de radio online de música latina en vivo inspirada en **Grand Theft Auto VI**, con reproductor sincronizado, visualizador de espectro Web Audio, consola DJ profesional en vivo, sala de chat interactiva y sistema de peticiones musicales verificadas.

## Plataformas y Enlaces Oficiales

| Superficie | Enlace | Descripción |
| :--- | :--- | :--- |
| **Emisora Web (Oyentes)** | https://cocoteofm.vercel.app | Portal principal con reproductor en vivo, chat en tiempo real, peticiones y secciones interactivas (ES/EN). |
| **Centro de Control / Gestión de Radio** | https://cocoteofm-cabina.vercel.app | Plataforma de administración y cabina DJ para gestionar música, locuciones, programación, pedidos y mezcla en vivo. |
| **Revisión de Pagos** | https://cocoteofm.vercel.app/api/payments/review | Panel protegido para validar o rechazar comprobantes de peticiones por Yape y Binance. |

## Características Principales

- **Señal de Radio Sincronizada y Emisión DJ en Vivo:** Programación automática continua con inserción configurable de locuciones/jingles cada *N* pistas, o transmisión directa en tiempo real desde la mesa de mezcla de cabina.
- **Consola DJ Integrada (`MixCN`):** Dos platos virtuales con análisis de ondas y BPM en Web Worker, ecualización de 3 bandas, filtros, crossfader, hot cues, loops, modo Auto-DJ y catálogo sincronizado con las peticiones del público.
- **Gestión de Biblioteca en la Nube:** Subida directa de canciones y locuciones (hasta 50 MB por pista en MP3, M4A/AAC, OGG, WAV o FLAC) respaldada por Supabase Storage (`station-audio`).
- **Chat en Tiempo Real y Presencia:** Sala en vivo con selección de personaje, alias personalizable, reacciones rápidas y conteo activo de oyentes conectados.
- **Peticiones Musicales Multi-Pasarela:** Confirmación automática mediante PayPal IPN ($1.00 USD) y recepción/revisión de comprobantes para Yape (S/ 4.00) y Binance Pay / USDT en red Solana (1 USDT).

## Estructura del Proyecto

```text
Cocoteo FM/
├── app/
│   ├── api/                 # Endpoints de emisora, señal DJ, sala, presencia, mensajes y pagos
│   ├── cabina/              # Centro de Control y consola DJ (/cabina)
│   ├── chat.tsx             # Sala de chat y pestaña de peticiones en vivo
│   ├── player.tsx           # Reproductor principal y visualizador Web Audio
│   ├── request-payment.tsx  # Flujo de pagos (PayPal, Yape, Binance)
│   ├── rockstar-sections.tsx# Secciones temáticas, catálogo y tienda
│   ├── layout.tsx           # Metadatos SEO, Open Graph e internacionalización base
│   └── page.tsx             # Página principal de la emisora
├── components/
│   ├── ui/                  # Primitivas de interfaz (shadcn/ui)
│   ├── media-protection.tsx # Protección de recursos visuales
│   ├── mobile-nav.tsx       # Navegación móvil compartida
│   └── PulseHeart.tsx       # Indicador animado de "Me gusta"
├── db/                      # Definición de esquema Drizzle (SQLite/D1/Turso)
├── drizzle/                 # Migraciones SQL locales
├── hooks/                   # Hooks reutilizables de interfaz
├── lib/                     # Lógica de programación, puente DJ, pagos, i18n y Supabase
├── public/
│   ├── art/                 # Logotipos, portadas, avatares y códigos QR
│   ├── audio/               # Muestra instrumental local
│   ├── fonts/               # Tipografías locales y licencias OFL
│   └── mixcn/               # Bundle estático compilado de la mesa DJ
├── scripts/                 # Utilidades de compilación (build-mixcn.mjs) y entorno
├── supabase/
│   ├── schema.sql           # Esquema principal Postgres, RLS, triggers y buckets en Supabase
│   └── dj-signal.sql        # Estado y políticas de señalización para emisión DJ en vivo
├── vendor/
│   └── mixcn/               # Código fuente de la consola DJ y motor de audio WebWorklet
├── worker/                  # Entrada para ejecución opcional en Cloudflare Workers
├── next.config.ts           # Enrutamiento dual para emisora pública y superficie de cabina
├── vercel.json              # Configuración de compilación y cabeceras para Vercel
└── package.json             # Dependencias y scripts del proyecto
```

## Desarrollo Local

Requiere **Node.js 22.13** o superior.

```powershell
# Instalar dependencias
npm install

# Recompilar la consola DJ (cuando se modifique vendor/mixcn)
npm run build:mixcn

# Iniciar servidor de desarrollo Next.js
npm run dev:next

# Verificar compilación de producción y linter
npm run build:next
npm run lint
```

## Variables de Entorno y Despliegue en Vercel

El repositorio alimenta **dos proyectos independientes en Vercel** conectados a la rama `main`:

1. **`cocoteofm` (`https://cocoteofm.vercel.app`)** — Superficie pública de oyentes y API principal. En producción redirige `/cabina` hacia `https://cocoteofm-cabina.vercel.app/cabina`.
2. **`cocoteofm-cabina` (`https://cocoteofm-cabina.vercel.app`)** — Superficie exclusiva de gestión y consola DJ configurada con `COCOTEO_SURFACE=cabina`, indexación deshabilitada (`noindex, nofollow`) y proxy transparente hacia la API de la emisora principal.

### Variables principales

- `SUPABASE_URL` / `SUPABASE_ANON_KEY` / `SUPABASE_SERVICE_ROLE_KEY` — Persistencia de pistas, programación, chat, presencia, contadores y comprobantes.
- `CABINA_PASSWORD` — Contraseña de acceso al Centro de Control (`/cabina`).
- `DJ_SIGNAL_TOKEN` — Token de señalización para transmisión de mezcla en vivo desde cabina.
- `PAYMENT_REVIEW_PASSWORD` — Contraseña HTTP Basic (usuario `cabina`) para `/api/payments/review`.
- `PAYPAL_BUSINESS` / `PAYPAL_SANDBOX` — Configuración de cobro y validación IPN de PayPal.
- `RADIO_STREAM_URL` / `RADIO_NOW_PLAYING_URL` — Opcionales si se desea priorizar un flujo Icecast/AzuraCast externo sobre la programación sincronizada de cabina.
- `COCOTEO_SURFACE` — Definir como `cabina` únicamente en el proyecto de Vercel `cocoteofm-cabina`.

## Créditos y Licencias

Proyecto creado, adaptado y mejorado por **Jose Manuel Mejia Medina**.  
Material gráfico promocional inspirado en [Rockstar Games](https://www.rockstargames.com/VI). Las licencias tipográficas y de componentes integrados se conservan en `public/fonts/` y `public/mixcn/LICENSE`.
