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

La portada, el reproductor y el chat están en `app/`. La consola de la emisora está en `app/cabina/` y la programación musical se calcula en `lib/radio-schedule.ts`. Si modificas la mesa de mezcla en `vendor/mixcn/`, ejecuta `npm run build:mixcn` para regenerar la versión que carga la cabina.

## Despliegue

La emisora y la cabina se publican como dos proyectos de Vercel desde la rama `main`. El proyecto de la cabina utiliza `COCOTEO_SURFACE=cabina` y se conecta a la API de la emisora. Supabase almacena las pistas, la programación y los mensajes del chat.

## Créditos

Proyecto de Jose Manuel Mejia Medina. La dirección visual toma como referencia [Grand Theft Auto VI](https://www.rockstargames.com/VI). Las licencias de las tipografías y de la consola se encuentran en [public/fonts](public/fonts/) y [public/mixcn/LICENSE](public/mixcn/LICENSE).
