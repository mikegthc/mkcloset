# MkCloset — la aplicación (demo TFM)

**Nombre:** MkCloset · **URL de trabajo:** https://mkcloset.santyvv1993.workers.dev
**Qué es:** armario digital con recomendación de outfits. Cuatro pantallas, dos llamadas al modelo por recomendación, sin servidor propio. Implementa `03-tecnico/ESPECIFICACIONES-TECNICAS.md` v1.1.

---

## Cómo está armado

| Pieza | Archivo | Qué hace |
|---|---|---|
| Router y API | `src/index.ts` | sesión por código de acceso, límite por validador, las quince rutas |
| Taxonomía y validación | `src/taxonomia.ts` | 5 categorías / 19 subcategorías, 16 colores con ancla CIELAB, valores por defecto |
| Motor de reglas | `src/motor.ts` | combinaciones, filtros de género/ocasión/clima, puntaje y relajación en el orden de §4.3 |
| Gemini | `src/gemini.ts` | visión con esquema de respuesta, texto con validador anti-alucinación |
| Prompts | `src/prompts.json` | **fuente única**: el Worker los importa y los bancos de Python los leen del mismo archivo |
| Base | `esquema.sql` + `semilla.sql` | 7 tablas de §7; semilla con 12 validadores y 2 armarios |
| Front | `public/` | HTML/CSS/JS sin framework, rutas por hash, pipeline de foto en `foto.js` (redimensión, EXIF fuera y **balance de blancos**, que corrige la luz cálida de casa). El alta tiene **dos modos** (una prenda / **el conjunto entero**) y **dos entradas de foto**: `Sacar foto` (`capture="environment"`) y `Elegir de la galería` (sin `capture`, porque en Android `capture` abre la cámara y esconde la galería) |

## Poner a andar

```bash
cd 07-app
npm install
npx wrangler d1 execute mkcloset --local --file=esquema.sql
npx wrangler d1 execute mkcloset --local --file=semilla.sql
# .dev.vars con GEMINI_API_KEY y SECRET (no se versiona)
npx wrangler dev                 # http://127.0.0.1:8787
npx wrangler deploy              # publica en workers.dev
```

Los **armarios sembrados** (los que ve quien entra con `DEMOM1` / `DEMOF1`) son **prendas reales del lote de Michael con su foto recortada** como miniatura: 13 prendas por armario, generadas por `tools/sembrar_armarios.py` a partir de `banco-pruebas/img-maik/`. Formalidad y estación salen de `DEFAULTS`, igual que en un alta normal. (Antes eran siluetas SVG dibujadas, porque las fotos libres de Openverse no servían: ver `03-tecnico/BANCO-DE-PRUEBAS.md`.)

Cada prenda lleva su **chip de procedencia** («modelo 95 %», «corregido», «el modelo dudó», «sembrado») y la recomendación muestra **cómo se eligió**: combinaciones revisadas, qué regla se relajó y cuántas alternativas quedaron.

Códigos de prueba de la semilla: `DEMOM1` (perfil M), `DEMOF1` (perfil F), y `MKM001…MKM006` / `MKF001…MKF006` para los doce validadores.

## Los bancos de prueba (lo que se puede volver a medir)

| Script | Qué mide | Último resultado (contra producción) |
|---|---|---|
| `bench/vision.py` | el prompt de visión contra el banco de 25 imágenes | categoría 96 % · subcategoría 64 % · color 84 % · 1,8 s de mediana |
| `bench/vision_outfit.py` | **experimental**: el prompt de lista (todas las prendas del outfit) contra `banco-pruebas/img-personas` | 2,70 prendas por foto · 19/27 con 3 o más · 1 inventada de 73 · 2,0 s · 71 tokens por prenda |
| `bench/motor_real.mjs` | **el motor contra outfits reales**: los 27 conjuntos de las fotos de persona entran como armario y se mira qué recomienda (usa `src/motor.ts` empaquetado con esbuild, no una copia) | conjunto real en el top 20: **22/27** · sin ninguna combinación: **3/27** (las tres son fotos sin la prenda de arriba o de abajo) |
| `bench/humo.py [base]` | recorrido completo por la API (registro → armario → outfit → alta → borrado) | 15/15 local y remoto |
| `bench/aceptacion.py [base]` | E4 (prendas fuera del armario), E9 (filtro de género), E11 (9 combinaciones de ocasión y clima) | 0 fugas en 110 citas · 0 cruces con 3 femeninas dentro · 9/9 |
| `bench/e10.py [base]` | la foto que sale del navegador: peso, lado mayor y EXIF | 7,9 MB → 43 KB, 1024 px, sin APP1 |
| `bench/balance.py [base] [foto]` | el **balance de blancos** del navegador: desvío de canal antes y después de `procesar()` | luz cálida: \|R−B\| 59,9 → **0,8** (corrige) |
| `bench/alta_navegador.py [base] [foto]` | el alta de una prenda por el navegador real: procesa, manda, lee la tarjeta | foto cálida → camisa/blanco, con la línea de corrección de luz |
| `bench/movil.py [base] [--solo webkit\|chromium]` | el recorrido completo en **dos motores de móvil**: Safari de iPhone (WebKit) y Chrome de Pixel | los dos **CUMPLE**: armario, outfit con trazabilidad, alta con corrección de luz y conjunto de 4 prendas, 0 errores de consola |
| `bench/conjunto.py [base] [foto]` | el **alta de conjunto** por el navegador real: detecta, guarda, comprueba el armario y limpia | 4 prendas de una foto de persona, todas con `origen='conjunto'` |
| `bench/capturas.py [base] [salida]` | las pantallas a 390×844: registro, armario, outfit, alta, **alta con la detección**, Mi Cuenta y el borrado en sus dos estados | en `bench/out/pantallas/` |
| `bench/temas.py [base]` | el armario en modo claro y oscuro (verifica la sesión antes de capturar) | en `bench/out/temas/` |
| `bench/contraste.py [base]` | contraste WCAG AA en **los dos temas** y las cinco vistas: color calculado de cada texto contra el fondo opaco más cercano | 10/10 (223 textos) |
| `bench/ajustes-30nov.py [base]` | REQ-01, 06, 09 y 14: alta sin escritura, accesorios fuera, clima verificado, etiquetas legibles | 11/11 |
| `bench/ajustes-30nov-b.py [base]` | REQ-02, 10, 11, 12, 13, 15, 16 y 18: forzar, carga múltiple, Mi Cuenta, filtros, voseo, «te falta» | 21/21 |
| `bench/ui-30nov.py [base]` | los ajustes de servidor **en Chromium real**, con recarga de por medio | 7/7 |
| `bench/ui-30nov-b.py [base]` | filtros, carga múltiple, Mi Cuenta (con la alineación de los datos medida por `getBoundingClientRect` y el modo de la lista a 320, 390 y 900 px) y «te falta» en Chromium real | 17/17 |
| `bench/fondo-motores.py [base]` | REQ-08 en Chromium **y** WebKit: la segmentación es creíble, el recorte es PNG 3:4 con fondo transparente, se ve antes de guardar y el modelo se descarga una sola vez | 20/20 |
| `bench/composicion.py [base]` | REQ-17 sin backend: arma el flat-lay con prendas de mentira y comprueba con `getBBox` que ninguna etiqueta se cruce con una celda y que nada se salga del viewBox | 9/9 |
| `bench/opciones.py [base]` | REQ-02: «Otra opción» recorre combinaciones distintas (ninguna prenda más de 3 veces), al agotarse lo dice y «Volver a generar» trae otra con texto nuevo | 13/13 |

`bench/vision.py` acepta `--modelo`, `--resolucion` (high/medium/low) y `--limite`: es el mismo arnés que después usa el benchmark 3 + 3.

`bench/movil.py` necesita Playwright en el venv del proyecto (`uv venv .venv` → `uv pip install --python .venv/Scripts/python.exe playwright` → `.venv/Scripts/python -m playwright install webkit chromium`). Es el único banco que no corre con el Python del sistema.

La prueba E9 necesita prendas del género contrario dentro del armario, si no pasa por vacío: se cargan y se limpian con `bench/preparar-e9.sql` (`wrangler d1 execute mkcloset --file=bench/preparar-e9.sql --remote` y luego el `DELETE` que está comentado al final).

## Lo que falta

0. **Ensayo del guion en un teléfono de verdad**: el selector de archivos del sistema (llegar a WhatsApp o a Fotos) y la cámara real no se pueden simular; el recorrido ya pasa en WebKit y Chromium.
1. **Fotos reales de Michael** (20–30 por el celular): son las que hacen válido el acierto de E2 y la latencia de §9.
2. **Confirmar los doce códigos** con los alias y el género de cada validador; hoy son de ejemplo.
3. **Prueba de 12 sesiones simultáneas** antes de repartir la URL (E6), y el precalentamiento 10 minutos antes.
4. **Purga de 30 días** de miniaturas y de 7 días de `peticion`: la tabla existe, la tarea programada todavía no.
4-bis. **Dos huecos del motor** que se pueden cerrar sin datos nuevos: el abrigo de entretiempo no entra en clima cálido ni frío, y el armario no admite dos capas de arriba. **`chaleco` no existe en la taxonomía** (salió 2 veces en 27 fotos).
5. **Guion de 5 minutos** cronometrado (E7) y video de respaldo.

## Notas de operación

- El límite por validador es de 200 peticiones por hora y 400 por día (se subió el 22-nov: con 60, una batería de pruebas completa lo agotaba y todo lo demás respondía 429). **Los bancos de prueba lo agotan**: después de correr `humo.py` y `aceptacion.py` seguidos, las siguientes llamadas devuelven 429. Se limpia con
  `npx wrangler d1 execute mkcloset --remote --command "DELETE FROM peticion WHERE usuario_id IN ('u_demoM','u_demoF')"`.
- Cloudflare bloquea con error 1010 las peticiones que llegan con `User-Agent: Python-urllib` (firma de navegador baneada). Por eso los bancos mandan `MkCloset-bench/0.1`.
- La caché de outfit se invalida sola al cambiar el armario (hash de ids + corregidas) y al corregir una prenda.

## Bancos de la entrega del 30-nov

Los cinco bancos de la tabla de arriba corren **contra producción** sin argumentos (por defecto apuntan a la `workers.dev`), imprimen una línea por comprobación y cierran con **«N/M comprobaciones correctas»**: ese es el número que se cita en `ESTADO.md`. El borrado de cuenta de `ajustes-30nov-b.py` se prueba sobre un código que crea el propio banco con la clave de administración de `.dev.vars`, nunca sobre un validador.

`bench/conjunto.py` y `bench/movil.py` **sí** necesitan que se les pase la base: su valor por defecto es el `wrangler dev` local. Antes de arrancar navegadores comprueban `/api/salud`; si no hay nadie escuchando lo dicen y se van con código 2 en vez de terminar en `Could not connect to server`. Los dos guardan con fondo quitado: la segmentación cuesta ~1,5 s **por foto** (no por prenda) y se hace al analizar, así que esperan a que la vista navegue al armario en vez de dormir un tiempo fijo.

`bench/captura-outfit.py` deja `bench/out/composicion.png` para revisar el flat-lay del REQ-17.

## Alternativas del outfit (REQ-02)

El motor puntúa todas las combinaciones y devuelve las 20 mejores, pero esas 20 repiten prendas: con 3 prendas de arriba, 2 de abajo y 2 calzados, la misma camisa aparecía en 8 de las 20 y «Otra opción» parecía no hacer nada. `diversificar()` en `src/motor.ts` recorre la lista en orden de puntaje y acepta una combinación solo si **ninguna de sus prendas llegó ya a 3 apariciones** en lo aceptado (`TOPE_APARICIONES`). En el armario demo eso deja **8 combinaciones distintas de 20**, con un máximo de 3 apariciones por prenda.

Sobre esa lista:

- **Otra opción** pide la siguiente por índice (`GET /api/outfit/otra?saltar=N`) y el índice se guarda en `sessionStorage` por ocasión y clima, así que no se repite al salir de la vista y volver. La tarjeta muestra cuántas quedan.
- Cuando ya no quedan, el botón desaparece y aparece el aviso **«Se terminaron las combinaciones distintas de este armario para esa ocasión y ese clima. Vuelve a generar para empezar de nuevo, o carga más prendas.»** con las dos salidas.
- **Volver a generar** no reutiliza la caché y sirve la **siguiente** combinación que el usuario no vio (`POST /api/outfit` con `forzar` y `desde`), con el texto recién redactado por el modelo. Antes volvía a recomendar y devolvía siempre la misma: era un recargar.
- `GET /api/outfit/otra` responde `estado: sin_alternativas` si se le pide más allá del final, en vez de repetir la última (que era el defecto anterior).

## Fondo transparente (REQ-08)

`public/modelos/u2netp.onnx` (4,5 MB) y `public/vendor/ort/` (onnxruntime-web: `ort.wasm.min.mjs` + `ort-wasm-simd-threaded.wasm`, 11,2 MB) se sirven desde el propio dominio; no hay ningún servicio de terceros. El modelo segmenta **el objeto saliente**: en una foto de persona con la prenda puesta conserva a la persona, y en una prenda sola conserva la prenda. La primera foto de una sesión tarda ~4,7 s (descarga) y las siguientes ~1,5 s. Si el modelo no carga, el recorte sale sin transparencia y la app sigue funcionando.

El proceso está en `public/fondo.js` (segmentar) y `public/foto.js` (recortar), en este orden y por estas razones:

1. **Encaje sin deformar.** La foto entra en el cuadrado de 320 px del modelo con su proporción; las bandas se rellenan con la misma foto estirada y desenfocada. Antes se estiraba a 320×320: un jean de 232×341 entra aplastado y el modelo pierde la silueta. El relleno por espejo se probó y se descartó: duplica mangas en los bordes y el modelo devuelve una mancha torcida.
2. **Una pasada por foto, no por prenda.** El modelo ve la escena completa, con pared alrededor. Con el recorte al ras (6 % de margen) la prenda tocaba los cuatro bordes y el modelo no tenía de dónde sacar el contorno: devolvía un bloque del tamaño del marco. De paso, un conjunto de cuatro prendas cuesta una inferencia y no cuatro (la segmentación se memoriza por lienzo).
3. **Calibración absoluta.** La salida de u2net es una sigmoide 0-1 y se usa una rampa fija alrededor de 0,5. Antes se estiraba con mín/máx, y con eso el píxel más alto de una máscara mala (ruido) quedaba opaco al 100 %: de ahí los velos grises sobre toda la tarjeta.
4. **Limpieza.** Se queda la componente mayor y las que pesan ≥ 10 % de ella, se rellenan los huecos interiores y se suaviza el borde. Con el 30 % se perdían mangas separadas por una sombra.
5. **Recorte 3:4 al contenido.** 256×341, recortando la foto y el alfa con la misma geometría. Sin caja del modelo de visión, la caja sale del alfa, así la prenda llena la tarjeta en vez de quedar chica en una esquina.
6. **Diagnóstico honesto.** Si la máscara no es creíble (casi nada, casi todo, o el contorno no cae sobre un filo real) se devuelve `ok: false`, la app guarda el recorte **sin** transparencia y lo dice en pantalla. El aviso de credibilidad compara el gradiente bajo el contorno con el gradiente medio de la foto (`filo`, corte 4,5): en el lote de calibración, las fotos buenas dan 5,5-13,6 y los recortes falsos 3,1-3,6.

**Límite conocido, medido:** cuando la prenda y el fondo tienen casi el mismo color (chaqueta crema sobre muro blanco, ΔE ≈ 3) ningún modelo lo resuelve: u2netp, silueta (44 MB) e IS-Net (178 MB) devuelven la misma silueta inventada. No es falta de modelo, es que no hay contorno visible. Por eso el paso 6 existe: es preferible una foto recortada a un recorte que se come la pared. La guía de la pantalla de alta recomienda fondo de contraste.

**Probado y descartado: `u2net_cloth_seg`** (el modelo de ropa de la misma familia, 176 MB). Con la implementación de referencia de rembg sí devuelve la prenda —y no la persona— en una foto de persona, que es justo el caso donde u2netp falla (30 % de recortes creíbles en 27 fotos de persona). Pero: los bordes salen dentados, falla en 3 de 5 fotos de producto (cobertura 73-77 % = se come la escena), tarda ~1,9 s por imagen y pesa **40 veces** más que u2netp. Para una web móvil no entra. Queda anotado para reevaluarlo cuantizado a int8 (~44 MB) si alguna vez hace falta cortar prendas en fotos de persona; el detalle de la medición está en `D:/hermes/workspace/mkcloset-ropa` (`probar-cloth-rembg.py`, `salida/cloth2/`).

El recorte se calcula **al analizar la foto**, no al guardar, y se muestra en la tarjeta («Así se va a ver en tu armario») para que el usuario decida antes de confirmar. Eso mueve el segundo y medio del botón Guardar al momento de analizar.
