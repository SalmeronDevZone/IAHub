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

## Auditor de calidad

`scripts/audit.mjs` revisa cada día, antes de publicar:

- **Datos:** precios y notas iguales a los de la fuente, clasificaciones bien ordenadas, sin duplicados, modelos retirados ni saltos sospechosos.
- **Página:** la abre en un navegador real con los cuatro criterios y comprueba que muestra lo que dicen los datos.
- **Accesibilidad y privacidad:** contraste, etiquetas y que no se cargue nada de terceros.
- **Enlaces:** que respondan.

Un **error** detiene la publicación y la web conserva los datos anteriores. Un **aviso** solo queda en el informe, visible en cada ejecución de la pestaña Actions.

## En tu ordenador

Necesitas Node 24 o posterior. No hay dependencias que instalar.

```sh
node --test                 # pruebas
node scripts/update.mjs     # descarga los datos de hoy
node scripts/audit.mjs      # pasa el auditor
npx serve docs              # abre la web
```

Para actualizar sin esperar a mañana: pestaña **Actions** → **Actualizar y publicar** → **Run workflow**.
