# Cocoteo FM

![Portada de Cocoteo FM con el reproductor de vinilo y el chat en vivo al atardecer](docs/assets/cocoteo-fm-portada.png)

Cocoteo FM es una radio online inspirada en *Grand Theft Auto VI*. En la cabina se mezclan canciones latinas y locuciones. Si entras a mitad de un tema, escuchas el mismo tramo que el resto de los oyentes. El chat está junto al reproductor para que puedas comentar lo que suena o pedir una canción.

[Escuchar Cocoteo FM](https://cocoteofm.vercel.app) · [Entrar a la cabina](https://cocoteofm-cabina.vercel.app/cabina)

## Desarrollo local

El proyecto requiere Node.js 22.13 o superior. Desde la raíz del repositorio, ejecuta lo siguiente.

```sh
npm install
npm run dev
```

Si modificas la mesa de mezcla en `vendor/mixcn/`, ejecuta `npm run build:mixcn` para regenerar la versión que carga la cabina.

## Estructura del proyecto

| Ruta | Qué encontrarás |
| --- | --- |
| `app/` | La portada, el reproductor y el chat. En `app/cabina/` se gestiona la emisora y en `app/api/` están los servicios que consultan ambas interfaces. |
| `components/` y `hooks/` | Componentes de interfaz y lógica reutilizable de React. |
| `lib/` | La lógica de la emisora. El archivo `radio-schedule.ts` determina qué canción o locución está al aire. |
| `db/`, `drizzle/` y `supabase/` | El esquema de datos, las migraciones de Drizzle y los archivos SQL de Supabase. |
| `public/` | Recursos que carga el navegador, incluidas las imágenes, las tipografías y la consola compilada. |
| `vendor/mixcn/` y `scripts/` | El código fuente de la mesa de mezcla y las herramientas de desarrollo y compilación. |
| `worker/` | El punto de entrada de Cloudflare Workers. |
| `docs/assets/` | Las imágenes de la documentación, incluida la portada de este README. |

## Despliegue

La emisora y la cabina se publican como dos proyectos de Vercel desde la rama `main`. El proyecto de la cabina utiliza `COCOTEO_SURFACE=cabina` y se conecta a la API de la emisora. Supabase almacena las pistas, la programación y los mensajes del chat.

## Créditos

Proyecto de Jose Manuel Mejia Medina. La dirección visual toma como referencia [Grand Theft Auto VI](https://www.rockstargames.com/VI). Las licencias de las tipografías y de la consola se encuentran en [public/fonts](public/fonts/) y [public/mixcn/LICENSE](public/mixcn/LICENSE).

## Uso del proyecto y convivencia

Cocoteo FM nació para compartir música y conversar. La monetización no es su finalidad principal. Para reutilizar o distribuir el proyecto, solicita autorización previa a Jose Manuel Mejia Medina. La [licencia del proyecto](LICENSE) explica cómo pedir permiso y cómo solicitar la retirada inmediata de una obra de la plataforma.

En el chat y en la cabina, trata con respeto a los demás oyentes y artistas. Puedes discrepar sobre una canción o pedir otro tema. Evita el acoso, la discriminación, el spam y la difusión de datos personales ajenos.
