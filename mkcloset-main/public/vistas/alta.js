// Vista 1 — alta de prenda y alta de conjunto: foto, vista previa, campos detectados editables (§6)
import { procesar, recortar } from '../foto.js';
import { HEX } from '../colores.js';
import { ESTACION, FORMALIDAD, AYUDA } from '../etiquetas.js';
import { segmentar } from '../fondo.js';

const SUBCATEGORIAS = {
  superior: ['camisa', 'blusa', 'camiseta', 'sueter', 'polera'],
  inferior: ['pantalon', 'jeans', 'falda', 'short'],
  completo: ['vestido', 'enterizo'],
  calzado: ['zapato', 'zapatilla', 'bota', 'sandalia'],
  abrigo: ['chaqueta', 'abrigo', 'blazer', 'saco'],
};
const COLORES = ['negro', 'blanco', 'gris', 'beige', 'marino', 'azul', 'celeste', 'verde', 'oliva', 'rojo', 'vino', 'rosa', 'morado', 'amarillo', 'naranja', 'marron'];
const PATRONES = ['liso', 'rayas', 'cuadros', 'floral', 'geometrico', 'animal', 'textura'];

const opciones = (nombre, valores, actual, sufijo = '', etiquetas = null) => `
  <select id="${nombre}${sufijo}" data-campo="${nombre}">
    ${valores.map((v) => `<option value="${v}"${v === actual ? ' selected' : ''}>${etiquetas?.[v] ?? v}</option>`).join('')}
  </select>`;

/**
 * REQ-08: la foto se segmenta UNA sola vez (da igual cuántas prendas tenga encima) y cada
 * prenda se recorta con ese alfa. Devuelve siempre una miniatura: si el modelo no está o la
 * máscara no es creíble, el recorte sale sin transparencia.
 */
const recorte = async (foto, caja = null) => {
  const seg = await segmentar(foto.lienzo);
  const mini = recortar(foto, caja, seg.alfa)
    ?? recortar(foto, caja, null)
    ?? foto.miniatura
    ?? null;
  return { mini, ok: seg.ok, motivo: seg.motivo };
};

const AVISO_CORTE = 'No se pudo separar el fondo: la prenda y el fondo se parecen. Se guarda el recorte tal cual, con el fondo.';

const MENSAJES_ERROR = {
  no_es_prenda: 'En esta foto no se ve una prenda. Encuadra solo la prenda y prueba otra vez.',
  fuera_de_taxonomia: 'Esto no entra en el armario: la app cataloga prendas de vestir y calzado, no gorras, bolsos, cinturones ni joyas.',
  saturado: 'El servicio está saturado. Prueba en un minuto.',
  imagen_grande: 'La imagen quedó muy pesada. Prueba con otra foto.',
};

/** Guía de foto: lo que las mediciones mostraron que sí rompe el etiquetado. */
const GUIA = `
  <details class="guia-foto">
    <summary>Cómo sacar la foto para que el modelo acierte</summary>
    <ul>
      <li><strong>Luz de ventana</strong>, no foco amarillo directo. Si la foto sale anaranjada, la app corrige el color sola.</li>
      <li><strong>La prenda entera</strong> dentro del cuadro: si cortás el cuello o el puño, el modelo adivina.</li>
      <li><strong>Fondo simple</strong> (la cama, una puerta, el piso). Sin gente y sin otras prendas al lado.</li>
      <li><strong>Mínimo 400 px</strong> de lado mayor: con 183 px el modelo confunde camisa con chaqueta.</li>
    </ul>
  </details>`;

export default async function montar(raiz, { api, avisar, navegar }) {
  let modo = 'una';

  raiz.innerHTML = `
    <section class="tarjeta">
      <div class="encabezado">
        <h1>Subir una prenda</h1>
        <p id="ayuda">Encuadra <strong>solo la prenda</strong>, con luz y sin gente. La foto se comprime en tu teléfono antes de salir.</p>
      </div>

      <div class="opciones modo-alta" style="margin-bottom:16px">
        <input type="radio" name="modo" id="modo-una" value="una" checked>
        <label for="modo-una">Una prenda</label>
        <input type="radio" name="modo" id="modo-conjunto" value="conjunto">
        <label for="modo-conjunto">El conjunto entero</label>
      </div>

      ${GUIA}

      <input type="file" id="archivo-camara" accept="image/*" capture="environment" hidden>
      <input type="file" id="archivo" accept="image/*" multiple hidden>
      <div class="botones">
        <button class="primario" type="button" id="btn-camara">Sacar foto</button>
        <button class="secundario" type="button" id="btn-galeria">Elegir de la galería</button>
        <button class="secundario" type="button" id="btn-varias">Elegir varias</button>
        <button class="secundario" type="button" id="btn-armario">Ver mi armario</button>
      </div>
      <p class="texto-suave">Si las prendas ya están en fotos del teléfono, usa <strong>Elegir de la galería</strong>: no hace falta sacarlas de nuevo. Con <strong>Elegir varias</strong> se suben hasta diez de una vez.</p>

      <div id="zona-trabajo"></div>
    </section>`;

  const zona = raiz.querySelector('#zona-trabajo');
  const input = raiz.querySelector('#archivo');            // galería / archivos
  const camara = raiz.querySelector('#archivo-camara');    // cámara directa
  const ayuda = raiz.querySelector('#ayuda');

  raiz.querySelectorAll('input[name="modo"]').forEach((r) => r.addEventListener('change', () => {
    modo = r.value;
    ayuda.innerHTML = modo === 'conjunto'
      ? 'Encuadra <strong>a la persona entera</strong>, de los hombros a los zapatos. La app detecta todas las prendas que se ven y vos confirmás cuáles guardar.'
      : 'Encuadra <strong>solo la prenda</strong>, con luz y sin gente. La foto se comprime en tu teléfono antes de salir.';
  }));

  raiz.querySelector('#btn-camara').addEventListener('click', () => camara.click());
  raiz.querySelector('#btn-galeria').addEventListener('click', () => input.click());
  raiz.querySelector('#btn-varias').addEventListener('click', () => input.click());
  raiz.querySelector('#btn-armario').addEventListener('click', () => navegar('armario'));

  const pintarFoto = (foto) => {
    const linea = `${Math.round(foto.peso / 1024)} KB enviados · ${foto.ancho}×${foto.alto} px · sin datos EXIF`
      + (foto.balance?.aplicado ? ` · se corrigió la luz de la foto (${foto.balance.ganancias.join(' / ')})` : '');
    return `
      <div class="previsualizacion${modo === 'conjunto' ? ' compacta' : ''}"><img src="data:image/jpeg;base64,${foto.imagen}" alt="Vista previa"></div>
      <p class="texto-suave" id="peso">${linea}</p>`;
  };

  const alElegir = async (origen) => {
    const archivos = Array.from(origen.files ?? []);
    origen.value = '';
    if (!archivos.length) return;

    if (modo === 'conjunto') {
      zona.innerHTML = `<div class="previsualizacion"><div class="cargando"><span class="punto"></span> preparando la imagen…</div></div>`;
      let foto;
      try {
        foto = await procesar(archivos[0]);
      } catch {
        avisar('No se pudo leer la foto. Prueba con otra imagen.', 'error');
        zona.innerHTML = '';
        return;
      }
      zona.innerHTML = `${pintarFoto(foto)}
        <div class="cargando"><span class="punto"></span> buscando todas las prendas del conjunto… esto tarda 2 a 4 segundos</div>`;
      return await conjunto(foto);
    }

    // REQ-10: varias fotos entran por acá, con una sola confirmación al final.
    if (archivos.length > 1) return await varias(archivos);

    zona.innerHTML = `<div class="previsualizacion"><div class="cargando"><span class="punto"></span> preparando la imagen…</div></div>`;
    let foto;
    try {
      foto = await procesar(archivos[0]);
    } catch {
      avisar('No se pudo leer la foto. Prueba con otra imagen.', 'error');
      zona.innerHTML = '';
      return;
    }

    zona.innerHTML = `${pintarFoto(foto)}
      <div class="cargando"><span class="punto"></span> analizando la prenda… esto tarda 2 a 4 segundos</div>`;
    return await una(foto);
  };

  /** Alta simple: el modelo devuelve una prenda y se corrige en la tarjeta. */
  const una = async (foto) => {
    const t0 = performance.now();
    let r;
    try {
      r = await api.detectar({ imagen: foto.imagen, mime: foto.mime });
    } catch (err) {
      zona.innerHTML = `${pintarFoto(foto)}
        <p style="color:var(--alerta)">${MENSAJES_ERROR[err.codigo] ?? err.message}</p>`;
      return;
    }

    const p = r.deteccion;
    // El recorte se hace ahora, no al guardar: el usuario tiene que VER si el recorte salió
    // bien antes de confirmar. Si la prenda y el fondo se parecen, se le dice ahí mismo.
    const corte = await recorte(foto);
    const avisoIncompleta = p.incompleta
      ? `<p style="color:var(--alerta)">El modelo no pudo decidir ${p.faltantes.join(', ')}. Elige el valor a mano antes de guardar.</p>`
      : '';

    zona.innerHTML = `${pintarFoto(foto)}
      <div class="recorte-prenda">
        ${corte.mini ? `<img src="${corte.mini}" alt="">` : ''}
        <div>
          <strong>Así se va a ver en tu armario</strong>
          <small>${corte.ok ? 'Con el fondo quitado.' : AVISO_CORTE}</small>
        </div>
      </div>
      <div class="campos-detectados">
        <label class="campo"><span>Subcategoría</span>${opciones('subcategoria', SUBCATEGORIAS[p.categoria] ?? [p.subcategoria], p.subcategoria)}</label>
        <label class="campo" title="${AYUDA.genero}"><span>Género de la prenda</span>${opciones('genero', ['M', 'F', 'unisex'], p.genero ?? 'unisex')}</label>
        <label class="campo"><span>Color principal</span>${opciones('color_primario', COLORES, p.color_primario ?? 'negro')}</label>
        <label class="campo"><span>Color secundario</span>${opciones('color_secundario', ['(ninguno)', ...COLORES], p.color_secundario ?? '(ninguno)')}</label>
        <label class="campo" title="${AYUDA.patron}"><span>Patrón</span>${opciones('patron', PATRONES, p.patron)}</label>
        <label class="campo" title="${AYUDA.formalidad}"><span>Formalidad</span>${opciones('formalidad', ['1', '2', '3', '4', '5'], String(p.formalidad), '', FORMALIDAD)}</label>
        <label class="campo" title="${AYUDA.estacion}"><span>Estación</span>${opciones('estacion', ['verano', 'entretiempo', 'invierno', 'todo'], p.estacion, '', ESTACION)}</label>
        <label class="campo"><span>Categoría detectada</span><input type="text" value="${p.categoria}" disabled></label>
      </div>
      ${avisoIncompleta}
      <p class="texto-suave">Confianza del modelo: ${Math.round((p.confianza ?? 0) * 100)}%${p.notas ? ` · ${p.notas}` : ''}</p>
      <div class="botones">
        <button class="primario" type="button" id="btn-guardar">Guardar prenda</button>
        <button class="secundario" type="button" id="btn-descartar">Descartar y subir otra</button>
      </div>`;

    // REQ-01: descartar ya no borra nada en el servidor — la detección nunca se guardó.
    raiz.querySelector('#btn-descartar').addEventListener('click', () => { zona.innerHTML = ''; });

    raiz.querySelector('#btn-guardar').addEventListener('click', async (e) => {
      const b = e.currentTarget;
      b.disabled = true;
      b.textContent = 'Guardando…';
      const cambios = {
        subcategoria: zona.querySelector('#subcategoria').value,
        genero: zona.querySelector('#genero').value,
        color_primario: zona.querySelector('#color_primario').value,
        patron: zona.querySelector('#patron').value,
        formalidad: Number(zona.querySelector('#formalidad').value),
        estacion: zona.querySelector('#estacion').value,
      };
      const sec = zona.querySelector('#color_secundario').value;
      cambios.color_secundario = sec === '(ninguno)' ? null : sec;

      // solo se manda lo que el usuario cambió: con eso se cuenta el acierto del modelo
      const distinto = Object.keys(cambios).filter((k) => {
        const actual = p[k] ?? (k === 'color_secundario' ? null : undefined);
        return String(actual) !== String(cambios[k]);
      });
      try {
        b.textContent = 'Guardando…';
        await api.guardar({
          id: r.id,
          deteccion: { ...p, ...cambios },
          miniatura: corte.mini,
          campos_editados: distinto,
          ms_cliente: Math.round(performance.now() - t0),
        });
        avisar(distinto.length ? 'Prenda guardada con tus correcciones.' : 'Prenda guardada en tu armario.');
        navegar('armario');
      } catch (err) {
        avisar(err.message, 'error');
        b.disabled = false;
        b.textContent = 'Guardar prenda';
      }
    });
  };

  input.addEventListener('change', () => alElegir(input));
  camara.addEventListener('change', () => alElegir(camara));

  /**
   * REQ-10 — carga múltiple: varias fotos en una pasada, corrección en lote y una sola
   * confirmación. Si una foto falla, las demás siguen y se informa cuál falló.
   */
  const varias = async (archivos) => {
    const filas = [];
    for (let i = 0; i < archivos.length; i++) {
      zona.innerHTML = `<div class="cargando"><span class="punto"></span> analizando ${i + 1} de ${archivos.length}… no cierres esta pantalla</div>`;
      let foto;
      try {
        foto = await procesar(archivos[i]);
      } catch {
        filas.push({ error: 'no se pudo leer el archivo' });
        continue;
      }
      const t0 = performance.now();
      try {
        const r = await api.detectar({ imagen: foto.imagen, mime: foto.mime });
        const corte = await recorte(foto);
        filas.push({ foto, id: r.id, p: r.deteccion, corte, ms: Math.round(performance.now() - t0) });
      } catch (err) {
        filas.push({ foto, error: MENSAJES_ERROR[err.codigo] ?? err.message });
      }
    }

    const validas = filas.filter((f) => f.p);
    if (!validas.length) {
      zona.innerHTML = `<p style="color:var(--alerta)">Ninguna de las ${archivos.length} fotos se pudo analizar. Prueba de a una.</p>`;
      return;
    }

    const items = filas.map((f, i) => {
      if (f.error) {
        return `<li class="conjunto-item">
          <span class="conjunto-mini" style="background:var(--alerta)"></span>
          <span class="conjunto-datos"><strong>No se pudo analizar</strong><small>${f.error}</small></span>
        </li>`;
      }
      return `<li class="conjunto-item" data-i="${i}">
        <input type="checkbox" id="inc-${i}" checked>
        ${f.corte?.mini ? `<img class="conjunto-mini" src="${f.corte.mini}" alt="">` : (f.foto.miniatura ? `<img class="conjunto-mini" src="${f.foto.miniatura}" alt="">` : '')}
        <label for="inc-${i}" class="conjunto-datos">
          <strong>${f.p.subcategoria} · ${f.p.color_primario ?? 'sin color'}</strong>
          <small>${f.p.categoria}${f.p.incompleta ? ' · el modelo dudó, revisa' : ''} · confianza ${Math.round((f.p.confianza ?? 0) * 100)} %</small>
        </label>
        <details class="conjunto-campos">
          <summary>Corregir</summary>
          <div class="conjunto-selects">
            <label class="campo"><span>Tipo</span>${opciones('subcategoria', SUBCATEGORIAS[f.p.categoria] ?? [f.p.subcategoria], f.p.subcategoria, `-${i}`)}</label>
            <label class="campo"><span>Color</span>${opciones('color_primario', COLORES, f.p.color_primario ?? 'negro', `-${i}`)}</label>
            <label class="campo"><span>Género</span>${opciones('genero', ['M', 'F', 'unisex'], f.p.genero ?? 'unisex', `-${i}`)}</label>
          </div>
        </details>
      </li>`;
    }).join('');

    zona.innerHTML = `
      <p class="texto-suave">${validas.length} de ${archivos.length} fotos leídas. Desmarca lo que no quieras guardar y corrige lo que esté mal: se guardan todas con una sola confirmación.</p>
      <ul class="lista-conjunto">${items}</ul>
      <div class="botones">
        <button class="primario" type="button" id="btn-guardar-varias">Guardar ${validas.length} ${validas.length === 1 ? 'prenda' : 'prendas'}</button>
        <button class="secundario" type="button" id="btn-descartar-varias">Descartar todo</button>
      </div>`;

    raiz.querySelector('#btn-descartar-varias').addEventListener('click', () => { zona.innerHTML = ''; });

    raiz.querySelector('#btn-guardar-varias').addEventListener('click', async (e) => {
      const b = e.currentTarget;
      b.disabled = true;
      b.textContent = 'Guardando…';
      let guardadas = 0;
      const fallaron = [];
      const marcadas = zona.querySelectorAll('.conjunto-item[data-i] input[type="checkbox"]:checked').length;
      for (const item of zona.querySelectorAll('.conjunto-item[data-i]')) {
        const i = Number(item.dataset.i);
        const f = filas[i];
        if (!f?.p) continue;
        if (!item.querySelector('input[type="checkbox"]').checked) continue;
        const cambios = {
          subcategoria: zona.querySelector(`#subcategoria-${i}`).value,
          color_primario: zona.querySelector(`#color_primario-${i}`).value,
          genero: zona.querySelector(`#genero-${i}`).value,
        };
        const distinto = Object.keys(cambios).filter((k) => String(f.p[k]) !== String(cambios[k]));
        try {
          b.textContent = `Guardando (${guardadas + 1} de ${marcadas})…`;
          const mini = f.corte?.mini ?? f.foto.miniatura ?? null;
          await api.guardar({
            id: f.id,
            deteccion: { ...f.p, ...cambios },
            miniatura: mini,
            campos_editados: distinto,
            ms_cliente: f.ms,
          });
          guardadas++;
        } catch (err) {
          fallaron.push(`${f.p.subcategoria}: ${err.message}`);
        }
      }
      if (fallaron.length) {
        avisar(`Se guardaron ${guardadas}. Fallaron ${fallaron.length}: ${fallaron[0]}`, 'error');
        b.disabled = false;
        b.textContent = 'Guardar prendas';
        return;
      }
      avisar(guardadas === 1 ? 'Se guardó 1 prenda en tu armario.' : `Se guardaron ${guardadas} prendas en tu armario.`);
      navegar('armario');
    });
  };

  /** Alta de conjunto: el modelo devuelve la lista y se confirma prenda por prenda. */
  const conjunto = async (foto) => {
    const t0 = performance.now();
    let r;
    try {
      r = await api.detectarConjunto({ imagen: foto.imagen, mime: foto.mime });
    } catch (err) {
      zona.innerHTML = `${pintarFoto(foto)}
        <p style="color:var(--alerta)">${MENSAJES_ERROR[err.codigo] ?? err.message}</p>`;
      return;
    }

    const prendas = r.prendas ?? [];

    // El modelo devolvió, por prenda, dónde está en la foto (box_2d). Con eso se recorta acá
    // la miniatura de cada una: es el único momento en que la foto completa existe, porque
    // el servidor la descarta. Si alguna caja no sirve, esa prenda queda con su ficha de color.
    // El recorte se hace en el navegador y viaja recién al guardar (REQ-01): antes cada
    // prenda se subea suelta y quedaba guardada aunque el usuario cerrara la pestaña.
    if (prendas.some((p) => p.box)) {
      // una sola segmentación para toda la foto: cada prenda se recorta con ese mismo alfa
      const seg = await segmentar(foto.lienzo);
      for (const p of prendas) {
        const mini = recortar(foto, p.box, seg.alfa);
        if (mini) p.miniatura = mini;
      }
    }

    const filas = prendas.map((p, i) => `
      <li class="conjunto-item" data-id="${p.id}" data-i="${i}">
        <input type="checkbox" id="inc-${i}" checked>
        ${p.miniatura
          ? `<img class="conjunto-mini" src="${p.miniatura}" alt="">`
          : `<span class="conjunto-mini" style="background:${HEX[p.color_primario] ?? '#8A8A8A'}"></span>`}
        <label for="inc-${i}" class="conjunto-datos">
          <strong>${p.subcategoria} · ${p.color_primario ?? 'sin color'}</strong>
          <small>${p.categoria}${p.incompleta ? ' · el modelo dudó, revisa' : ''} · confianza ${Math.round((p.confianza ?? 0) * 100)} %</small>
        </label>
        <details class="conjunto-campos">
          <summary>Corregir</summary>
          <div class="conjunto-selects">
            <label class="campo"><span>Tipo</span>${opciones('subcategoria', SUBCATEGORIAS[p.categoria] ?? [p.subcategoria], p.subcategoria, `-${i}`)}</label>
            <label class="campo"><span>Color</span>${opciones('color_primario', COLORES, p.color_primario ?? 'negro', `-${i}`)}</label>
            <label class="campo"><span>Género</span>${opciones('genero', ['M', 'F', 'unisex'], p.genero ?? 'unisex', `-${i}`)}</label>
          </div>
        </details>
      </li>`).join('');

    zona.innerHTML = `${pintarFoto(foto)}
      <p class="texto-suave">${prendas.length} ${prendas.length === 1 ? 'prenda detectada' : 'prendas detectadas'}. Desmarca lo que no quieras guardar y corrige lo que esté mal: el modelo no ve lo que queda fuera del cuadro.</p>
      <ul class="lista-conjunto">${filas}</ul>
      <div class="botones">
        <button class="primario" type="button" id="btn-guardar-conjunto">Guardar ${prendas.length} ${prendas.length === 1 ? 'prenda' : 'prendas'}</button>
        <button class="secundario" type="button" id="btn-descartar-conjunto">Descartar todo</button>
      </div>`;

    // REQ-01: no hay nada guardado que borrar.
    raiz.querySelector('#btn-descartar-conjunto').addEventListener('click', () => { zona.innerHTML = ''; });

    raiz.querySelector('#btn-guardar-conjunto').addEventListener('click', async (e) => {
      const b = e.currentTarget;
      b.disabled = true;
      b.textContent = 'Guardando…';
      let guardadas = 0;
      try {
        const lista = [];
        for (const item of zona.querySelectorAll('.conjunto-item')) {
          const i = Number(item.dataset.i);
          if (!item.querySelector('input[type="checkbox"]').checked) continue;
          const original = prendas[i];
          const cambios = {
            subcategoria: zona.querySelector(`#subcategoria-${i}`).value,
            color_primario: zona.querySelector(`#color_primario-${i}`).value,
            genero: zona.querySelector(`#genero-${i}`).value,
          };
          const distinto = Object.keys(cambios).filter((k) => String(original[k]) !== String(cambios[k]));
          const { id, miniatura, ...deteccion } = original;
          lista.push({ id, deteccion: { ...deteccion, ...cambios }, miniatura: miniatura ?? null, campos_editados: distinto });
        }
        if (!lista.length) {
          avisar('No dejaste ninguna prenda marcada.', 'error');
          b.disabled = false;
          b.textContent = 'Guardar prendas';
          return;
        }
        const res = await api.guardarConjunto({ prendas: lista, ms_cliente: Math.round(performance.now() - t0) });
        guardadas = res.guardadas ?? lista.length;
        avisar(guardadas === 1 ? 'Se guardó 1 prenda en tu armario.' : `Se guardaron ${guardadas} prendas en tu armario.`);
        navegar('armario');
      } catch (err) {
        avisar(err.message, 'error');
        b.disabled = false;
        b.textContent = 'Guardar prendas';
      }
    });
  };
}
