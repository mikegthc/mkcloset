// Vista 3 — outfit: ocasión, clima, tarjeta con prendas + justificación + "te falta" (§6)
import { sinFoto, chipProcedencia, HEX } from '../colores.js';
import { formalidadTexto, estacionTexto, AYUDA } from '../etiquetas.js';


const OCASIONES = [['casual', 'Casual'], ['laboral', 'Laboral'], ['formal', 'Formal']];
const CLIMAS = [['calido', 'Cálido'], ['templado', 'Templado'], ['frio', 'Frío']];

let ocasion = 'laboral';
let clima = 'templado';

/**
 * REQ-02 — cuántas alternativas se llevan vistas en esta ocasión y este clima.
 *
 * Antes vivía solo en memoria: al salir de la vista y volver, o al recargar, volvía a 0 y
 * «Otra opción» repetía la misma combinación. Ahora queda en `sessionStorage`, que es por
 * pestaña y se borra sola al cerrarla: ni se mezcla con otro usuario ni ensucia nada.
 */
const claveVistas = () => `outfit-vistas:${ocasion}:${clima}`;

const vistas = () => {
  try {
    return Math.max(0, Number(sessionStorage.getItem(claveVistas())) || 0);
  } catch {
    return 0;
  }
};

const marcarVistas = (n) => {
  try {
    sessionStorage.setItem(claveVistas(), String(Math.max(0, n)));
  } catch {
    /* modo privado sin storage: se pierde la memoria de la sesión, nada más */
  }
};

/** REQ-18: la sugerencia viene del servidor ya calculada; acá solo se pinta. */
const sugerenciasHtml = (r) => {
  const sug = (r.sugerencias ?? []).filter((s) => s && s.pieza);
  if (!sug.length) return '';
  return `<ul class="desglose">${sug.map((s) => `
    <li><strong>${s.pieza}</strong> en ${s.color} · formalidad ${formalidadTexto(s.formalidad)} · ${estacionTexto(s.estacion).toLowerCase()}
    <br><small>${s.motivo}</small></li>`).join('')}</ul>`;
};

/**
 * REQ-17 — composición del outfit tipo flat-lay, en SVG y con las miniaturas ya recortadas.
 * Sin generación de imagen por API: se colocan las piezas en una grilla fija (arriba, abajo,
 * abrigo y calzado) y cada una lleva su etiqueta al pie. Si falta la foto de una pieza, se
 * dibuja su ficha de color, igual que en el armario.
 *
 * La geometría se calcula; no hay números sueltos. Antes la etiqueta de la primera fila caía
 * dentro de la imagen de la segunda (quedaba 6 px por debajo del borde de su celda) y, como el
 * SVG pinta en orden, la imagen de abajo tapaba el texto de arriba. Con la celda a 3:4 —la
 * proporción real de la miniatura— la prenda tampoco se recorta al entrar en el cuadro.
 */
const ORDEN = ['superior', 'completo', 'inferior', 'abrigo', 'calzado'];
const ANCHO_CELDA = 176;
const ALTO_CELDA = Math.round((ANCHO_CELDA * 4) / 3);   // la miniatura es 256×341
const MARGEN = 12;
const SEPARACION_COLUMNA = 24;
const HUECO_PIE = 8;        // entre la imagen y su etiqueta
const ALTO_PIE = 22;        // la etiqueta y su respiro
const SEPARACION_FILA = 14; // entre una fila y la siguiente

const CELDAS = (piezas) => piezas.map((p, i) => {
  const columna = i % 2;
  const fila = Math.floor(i / 2);
  return {
    pieza: p,
    x: MARGEN + columna * (ANCHO_CELDA + SEPARACION_COLUMNA),
    y: MARGEN + fila * (ALTO_CELDA + HUECO_PIE + ALTO_PIE + SEPARACION_FILA),
    columna,
  };
});

export const composicion = (r) => {
  const piezas = (r.prendas ?? [])
    .filter((p) => ORDEN.includes(p.categoria))
    .sort((a, b) => ORDEN.indexOf(a.categoria) - ORDEN.indexOf(b.categoria));
  if (piezas.length < 2) return '';

  const celdas = CELDAS(piezas);
  const filas = Math.ceil(celdas.length / 2);
  const alto = celdas[celdas.length - 1].y + ALTO_CELDA + HUECO_PIE + ALTO_PIE + 4;

  const html = celdas.map(({ pieza: p, x, y }) => {
    const etiqueta = `${p.subcategoria}${p.color_primario ? ' · ' + p.color_primario : ''}`;
    const foto = p.miniatura
      ? `<image href="${p.miniatura}" x="${x}" y="${y}" width="${ANCHO_CELDA}" height="${ALTO_CELDA}"
            preserveAspectRatio="xMidYMid meet" clip-path="url(#recorte-${p.id})"/>`
      : `<rect x="${x}" y="${y}" width="${ANCHO_CELDA}" height="${ALTO_CELDA}" rx="14" fill="${HEX[p.color_primario] ?? '#c9c2b6'}"/>`;
    return `<g>
      <clipPath id="recorte-${p.id}"><rect x="${x}" y="${y}" width="${ANCHO_CELDA}" height="${ALTO_CELDA}" rx="14"/></clipPath>
      <rect x="${x}" y="${y}" width="${ANCHO_CELDA}" height="${ALTO_CELDA}" rx="14" fill="var(--fondo-2)"/>
      ${foto}
      <rect x="${x}" y="${y}" width="${ANCHO_CELDA}" height="${ALTO_CELDA}" rx="14" fill="none" stroke="var(--borde)"/>
      <text x="${x}" y="${y + ALTO_CELDA + HUECO_PIE + 14}" class="pie-composicion">${etiqueta}</text>
    </g>`;
  }).join('');

  return `<figure class="composicion">
    <svg viewBox="0 0 ${2 * MARGEN + 2 * ANCHO_CELDA + SEPARACION_COLUMNA} ${alto}"
         width="100%" role="img" aria-label="Composición del outfit propuesto"
         data-celdas="${filas}" data-ancho-pieza="${ANCHO_CELDA}" data-alto-pieza="${ALTO_CELDA}">${html}</svg>
    <figcaption>Cómo se ve el conjunto completo, pieza por pieza.</figcaption>
  </figure>`;
};

/** Traducción corta de los motivos de descarte del motor, para el panel de trazabilidad. */
const MOTIVOS = {
  estacion_opuesta: 'mezclar verano con invierno',
  formalidad_entre_capas: 'formalidad muy distinta entre arriba y abajo',
  formalidad_calzado: 'el calzado no acompaña la formalidad del conjunto',
  mismo_color: 'arriba y abajo del mismo color y patrón',
  dos_patrones: 'dos patrones fuertes juntos',
  una_sola_prenda: 'una sola prenda no alcanza para un conjunto',
  faltan_categorias: 'faltan categorías en el armario',
};

const tarjeta = (r) => {
  if (r.estado === 'armario_vacio' || r.estado === 'sin_combinaciones' || r.estado === 'sin_alternativas') {
    const faltan = (r.faltan ?? []).length
      ? `<div class="falta"><p>Falta: <strong>${r.faltan.join(' y ')}</strong></p>${sugerenciasHtml(r)}</div>`
      : '';
    const revisadas = typeof r.generadas === 'number'
      ? `<p class="texto-suave">Combinaciones revisadas: ${r.generadas} · descartadas por las reglas: ${r.descartadas ?? 0}</p>`
      : '';
    // por qué se descartaron: sin esto «6 descartadas» parece que se descartaron las prendas
    const motivos = (r.motivos ?? []).filter((m) => m && m.cantidad && m.regla !== 'faltan_categorias');
    const detalleMotivos = motivos.length
      ? `<ul class="desglose">${motivos.map((m) => `<li>${m.cantidad} ${m.cantidad === 1 ? 'combinación descartada' : 'combinaciones descartadas'}: ${MOTIVOS[m.regla] ?? m.regla}</li>`).join('')}</ul>`
      : '';
    const titulo = {
      armario_vacio: 'Falta ropa en el armario',
      sin_combinaciones: 'No hay combinaciones para eso',
      sin_alternativas: 'Se terminaron las opciones',
    }[r.estado];
    // Cuando ya no quedan combinaciones nuevas se ofrecen las dos salidas reales: volver a
    // generar (arranca la lista de cero con texto nuevo) o cargar más prendas.
    const salidas = r.estado === 'sin_alternativas'
      ? `<div class="botones">
           <button class="secundario" type="button" id="btn-otra2">Volver a generar</button>
           <button class="primario" type="button" id="btn-alta2">Cargar más prendas</button>
         </div>`
      : `<div class="botones"><button class="secundario" type="button" id="btn-alta2">Subir una prenda</button></div>`;
    return `<div class="tarjeta plana">
      <h2>${titulo}</h2>
      <p>${r.mensaje}</p>
      ${faltan}
      ${revisadas}
      ${detalleMotivos}
      ${salidas}
    </div>`;
  }

  const piezas = (r.prendas ?? []).map((p) => `
    <div class="pieza">
      ${p.miniatura ? `<img src="${p.miniatura}" alt="">` : sinFoto(p)}
      <div>
        <strong>${p.subcategoria}</strong>
        <small>${p.color_primario ?? 'sin color'} · ${p.patron} · <span title="${AYUDA.formalidad}">${formalidadTexto(p.formalidad)}</span> · <span title="${AYUDA.estacion}">${estacionTexto(p.estacion)}</span></small>
        ${chipProcedencia(p)}
      </div>
    </div>`).join('');

  const desglose = (r.desglose ?? []).length
    ? `<ul class="desglose">${r.desglose.map((d) => `<li>${d.criterio} ${d.puntos > 0 ? '+' : ''}${d.puntos}</li>`).join('')}</ul>`
    : '';

  const relajado = (r.relajado ?? []).length
    ? r.relajado.join(', ')
    : 'nada: entró con las reglas estrictas';
  const validas = typeof r.generadas === 'number' ? Math.max(0, r.generadas - (r.descartadas ?? 0)) : null;
  const restantes = typeof r.restantes === 'number' ? r.restantes : (r.alternativas ?? 0);
  const trazabilidad = typeof r.generadas === 'number'
    ? `<details class="trazabilidad" open>
         <summary>Cómo se eligió</summary>
         <dl>
           <dt>Revisé</dt><dd>${r.generadas} combinaciones posibles${validas !== null ? ` · ${validas} válidas` : ''}</dd>
           <dt>Relajé</dt><dd>${relajado}</dd>
           <dt>Quedan</dt><dd>${restantes} ${restantes === 1 ? 'alternativa distinta' : 'alternativas distintas'}${typeof r.total === 'number' ? ` de ${r.total}` : ''}</dd>
           <dt>Sin repetir</dt><dd>ninguna prenda aparece más de 3 veces</dd>
         </dl>
       </details>`
    : '';

  const falta = (r.falta ?? []).length
    ? `<div class="falta"><p>Te falta: <strong>${r.falta.join(', ')}</strong></p>${sugerenciasHtml(r)}</div>`
    : '';

  const respaldo = r.origen === 'plantilla'
    ? `<p class="texto-suave">Respuesta armada con el motor de reglas (el modelo de texto no estaba disponible).</p>`
    : r.origen === 'cache'
      ? `<p class="texto-suave">Esta misma consulta ya se había respondido; se reutiliza sin volver a llamar al modelo.</p>`
      : '';

  return `<div class="tarjeta plana">
    <h2>Para ${OCASIONES.find(([v]) => v === ocasion)[1].toLowerCase()} con clima ${CLIMAS.find(([v]) => v === clima)[1].toLowerCase()}</h2>
    ${composicion(r)}
    <div class="resultado">${piezas}</div>
    <p class="justificacion">${r.justificacion}</p>
    ${trazabilidad}
    ${desglose}
    ${falta}
    ${respaldo}
    <div class="botones" style="margin-top:18px">
      ${restantes > 0
        ? '<button class="secundario" type="button" id="btn-otra">Otra opción</button>'
        : `<p class="texto-suave">Se terminaron las combinaciones distintas de este armario para esa ocasión y ese clima. Vuelve a generar para empezar de nuevo, o carga más prendas.</p>
           <button class="secundario" type="button" id="btn-alta2">Cargar más prendas</button>`}
      <button class="sutil" type="button" id="btn-otra2">Volver a generar</button>
    </div>
  </div>`;
};

export default async function montar(raiz, { api, avisar, navegar }) {
  raiz.innerHTML = `
    <section class="tarjeta">
      <div class="encabezado">
        <h1>Arma mi outfit</h1>
        <p>Elige para qué es y cómo está el clima. El motor filtra tu armario y el modelo elige y explica.</p>
      </div>

      <label class="campo"><span>Ocasión</span>
        <div class="opciones">
          ${OCASIONES.map(([v, n]) => `<input type="radio" name="ocasion" id="oc-${v}" value="${v}" ${v === ocasion ? 'checked' : ''}><label for="oc-${v}">${n}</label>`).join('')}
        </div>
      </label>

      <label class="campo"><span>Clima</span>
        <div class="opciones">
          ${CLIMAS.map(([v, n]) => `<input type="radio" name="clima" id="cl-${v}" value="${v}" ${v === clima ? 'checked' : ''}><label for="cl-${v}">${n}</label>`).join('')}
        </div>
      </label>

      <div class="botones"><button class="primario" type="button" id="btn-armar">Arma mi outfit</button></div>
    </section>
    <div id="salida"></div>`;

  raiz.querySelectorAll('input[name="ocasion"]').forEach((i) => i.addEventListener('change', () => { ocasion = i.value; marcarVistas(0); }));
  raiz.querySelectorAll('input[name="clima"]').forEach((i) => i.addEventListener('change', () => { clima = i.value; marcarVistas(0); }));

  const salida = raiz.querySelector('#salida');
  const boton = raiz.querySelector('#btn-armar');

  const conectar = () => {
    raiz.querySelector('#btn-otra')?.addEventListener('click', async () => {
      // el índice sale de lo que ya se vio, no de un contador que se pierde al navegar
      const siguiente = vistas();
      try {
        const r = await api.otra(ocasion, clima, siguiente);
        marcarVistas(r.estado === 'sin_alternativas' ? (r.total ?? siguiente) : ((r.indice ?? siguiente) + 1));
        salida.innerHTML = tarjeta(r);
        conectar();
      } catch (err) { avisar(err.message, 'error'); }
    });
    // REQ-02: «Volver a generar» salta la caché y sirve la SIGUIENTE combinación que no se vio,
    // con el texto recién redactado; si ya se vieron todas, empieza la lista de nuevo.
    raiz.querySelector('#btn-otra2')?.addEventListener('click', () => generar(true));
    raiz.querySelector('#btn-alta2')?.addEventListener('click', () => navegar('alta'));
  };

  const generar = async (forzar = false) => {
    boton.disabled = true;
    boton.textContent = 'Armando…';
    salida.innerHTML = `<section class="tarjeta"><div class="cargando"><span class="punto"></span> revisando combinaciones y redactando la recomendación…</div></section>`;
    try {
      const r = await api.outfit(ocasion, clima, forzar, forzar ? vistas() : 0);
      marcarVistas(typeof r.indice === 'number' ? r.indice + 1 : 0);
      salida.innerHTML = tarjeta(r);
      conectar();
    } catch (err) {
      salida.innerHTML = `<section class="tarjeta"><h2>No se pudo armar</h2><p>${err.message}</p>
        <div class="botones"><button class="secundario" type="button" id="btn-reintentar">Reintentar</button></div></section>`;
      salida.querySelector('#btn-reintentar').addEventListener('click', () => generar(forzar));
    } finally {
      boton.disabled = false;
      boton.textContent = 'Arma mi outfit';
    }
  };

  boton.addEventListener('click', generar);
}
