# IAHub: ¿qué IA va mejor hoy?

**[Abrir la web](https://salmerondevzone.github.io/IAHub/)**

Consulta cada día el top 3 de modelos de IA, cuánto cuesta cada token y qué modelos acaban de salir. Gratis, sin cuentas, claves ni servidores.

## Qué puedes ver

- **Top 3 del día** según cuatro criterios: en general, para programar, según la gente y en calidad-precio.
- **Calculadora de gasto** con tus tokens de entrada y salida al mes.
- **Últimos modelos** con fecha, precio, contexto y nota, con buscador.
- **Historial** de quién ha ido primero.

## Cómo funciona

Una acción de GitHub se ejecuta cada mañana, descarga los datos, los guarda en `docs/data/` y publica la web en GitHub Pages. Si una fuente devuelve datos incompletos, se conservan los del día anterior.

| Criterio | Fuente |
| --- | --- |
| En general, para programar | [Artificial Analysis](https://artificialanalysis.ai), a través de [OpenRouter](https://openrouter.ai/models) |
| Según la gente | [Arena](https://huggingface.co/datasets/lmarena-ai/leaderboard-dataset) (CC BY 4.0) |
| Calidad-precio | Los que llegan al 80 % de la nota del líder, del más barato al más caro |
| Precios y fechas | [OpenRouter](https://openrouter.ai/models) |

Los precios son de tarifa. Los modelos que razonan gastan más tokens por tarea, así que el coste real puede variar.

## En tu ordenador

Necesitas Node 24 o posterior. No hay dependencias que instalar.

```sh
node --test                 # pruebas
node scripts/update.mjs     # descarga los datos de hoy
npx serve docs              # abre la web
```

Para actualizar sin esperar a mañana: pestaña **Actions** → **Actualizar y publicar** → **Run workflow**.
