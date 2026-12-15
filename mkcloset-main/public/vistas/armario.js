// Vista 2 — armario: grilla de miniaturas, contadores por ranura, borrar (§6)
import { sinFoto, chipProcedencia, procedencia } from '../colores.js';
import { formalidadTexto, estacionTexto, AYUDA } from '../etiquetas.js';


const RANURAS = [
  ['superior', 'superiores'], ['inferior', 'inferiores'], ['completo', 'de cuerpo entero'],
  ['abrigo', 'abrigos'], ['calzado', 'calzado'],
];

export default async function montar(raiz, { api, avisar, navegar }) {
  raiz.innerHTML = `<section class="tarjeta"><div class="cargando"><span class="punto"></span> abriendo tu armario…</div></section>`;

  let datos;
  try {
    datos = await api.armario();
  } catch (err) {
    raiz.innerHTML = `<section class="tarjeta"><h1>No se pudo abrir el armario</h1><p>${err.message}</p>
      <div class="botones"><button class="primario" type="button" id="btn-reintentar">Reintentar</button></div></section>`;
    raiz.querySelector('#btn-reintentar').addEventListener('click', () => montar(raiz, { api, avisar, navegar }));
    return;
  }

  const prendas = datos.prendas ?? [];
  const conteo = datos.conteo ?? {};

  if (!prendas.length) {
    raiz.innerHTML = `
      <section class="tarjeta vacio">
        <h1>Tu armario está vacío</h1>
        <p>Para que la app pueda recomendarte algo necesita, como mínimo, una prenda superior, una inferior y un calzado. Empieza por lo que más uses.</p>
        <div class="botones" style="justify-content:center">
          <button class="primario" type="button" id="btn-subir">Subir mi primera prenda</button>
        </div>
      </section>`;
    raiz.querySelector('#btn-subir').addEventListener('click', () => navegar('alta'));
    return;
  }

  // REQ-12: filtros por categoría con su contador, combinables con el buscador.
  const fichas = RANURAS.filter(([clave]) => conteo[clave])
    .map(([clave, nombre]) => `<button class="ficha filtro" type="button" data-cat="${clave}">${nombre} <b>${conteo[clave]}</b></button>`)
    .join('');

  raiz.innerHTML = `
    <section class="tarjeta plana">
      <div class="encabezado">
        <h1>Tu armario</h1>
        <p>${prendas.length} ${prendas.length === 1 ? 'prenda' : 'prendas'}. Toca una para cambiarle la etiqueta o borrarla.</p>
      </div>
      <label class="campo"><span>Buscar</span>
        <input type="text" id="buscar" placeholder="camisa, negro, rayas…" autocomplete="off">
      </label>
      <div class="contadores" id="filtros">
        <button class="ficha filtro activo" type="button" data-cat="">Todo <b>${prendas.length}</b></button>
        ${fichas}
      </div>
      <div class="botones" style="margin-bottom:20px">
        <button class="primario" type="button" id="btn-subir">Subir otra prenda</button>
        <button class="secundario" type="button" id="btn-outfit">Armar un outfit</button>
      </div>
      <p class="texto-suave" id="cuenta" role="status"></p>
      <div class="grilla" id="grilla"></div>
    </section>`;

  raiz.querySelector('#btn-subir').addEventListener('click', () => navegar('alta'));
  raiz.querySelector('#btn-outfit').addEventListener('click', () => navegar('outfit'));

  const grilla = raiz.querySelector('#grilla');
  const cuenta = raiz.querySelector('#cuenta');
  const filtro = { cat: null, texto: '' };

  const visibles = () => {
    const t = filtro.texto;
    return prendas.filter((p) => {
      if (filtro.cat && p.categoria !== filtro.cat) return false;
      if (!t) return true;
      const texto = `${p.subcategoria} ${p.color_primario ?? ''} ${p.color_secundario ?? ''} ${p.patron} ${p.genero}`.toLowerCase();
      return texto.includes(t);
    });
  };

  const pintarGrilla = () => {
    const lista = visibles();
    cuenta.textContent = lista.length === prendas.length
      ? ''
      : `${lista.length} de ${prendas.length} prendas${filtro.cat ? ' en ' + (RANURAS.find(([c]) => c === filtro.cat)?.[1] ?? filtro.cat) : ''}${filtro.texto ? ` que coinciden con «${filtro.texto}»` : ''}.`;
    grilla.innerHTML = lista.length
      ? lista.map((p) => `
        <button class="prenda${p.confianza !== null && p.confianza < 0.6 ? ' incompleta' : ''}" type="button" data-id="${p.id}">
          ${p.miniatura
            ? `<img src="${p.miniatura}" alt="${p.subcategoria} ${p.color_primario ?? ''}" loading="lazy">`
            : sinFoto(p)}
          <span class="datos">
            <strong>${p.subcategoria}</strong>
            <small>${p.color_primario ?? 'sin color'}${p.color_secundario ? ' y ' + p.color_secundario : ''} · ${p.genero}</small>
            ${chipProcedencia(p)}
          </span>
        </button>`).join('')
      : `<p class="texto-suave">Ninguna prenda coincide con ese filtro.</p>`;
  };

  raiz.querySelector('#filtros').addEventListener('click', (e) => {
    const boton = e.target.closest('.filtro');
    if (!boton) return;
    filtro.cat = boton.dataset.cat || null;
    raiz.querySelectorAll('.filtro').forEach((b) => b.classList.toggle('activo', b === boton));
    pintarGrilla();
  });

  raiz.querySelector('#buscar').addEventListener('input', (e) => {
    filtro.texto = e.target.value.trim().toLowerCase();
    pintarGrilla();
  });

  pintarGrilla();

  grilla.addEventListener('click', (e) => {
    const boton = e.target.closest('.prenda');
    if (boton) abrirFicha(prendas.find((p) => p.id === boton.dataset.id));
  });

  const abrirFicha = (p) => {
    const dialogo = document.createElement('dialog');
    dialogo.innerHTML = `
      <h2>${p.subcategoria}</h2>
      <p class="texto-suave" style="margin-bottom:16px">
        ${p.color_primario ?? 'sin color'}${p.color_secundario ? ' y ' + p.color_secundario : ''} · ${p.patron} ·
        formalidad <span title="${AYUDA.formalidad}">${formalidadTexto(p.formalidad)}</span> · <span title="${AYUDA.estacion}">${estacionTexto(p.estacion)}</span> · género ${p.genero}
      </p>
      <p class="texto-suave" style="margin-bottom:16px">${procedencia(p).texto}${p.origen === 'foto' ? ' · la etiqueta se puede corregir abajo' : ''}</p>
      <div class="opciones" style="margin-bottom:18px">
        ${['M', 'F', 'unisex'].map((g) => `
          <input type="radio" name="g" id="g-${g}" value="${g}" ${p.genero === g ? 'checked' : ''}>
          <label for="g-${g}">${g === 'M' ? 'Masculina' : g === 'F' ? 'Femenina' : 'Unisex'}</label>`).join('')}
      </div>
      <div class="botones">
        <button class="primario" type="button" id="dlg-guardar">Guardar género</button>
        <button class="peligro" type="button" id="dlg-borrar">Borrar prenda</button>
        <button class="sutil" type="button" id="dlg-cerrar">Cerrar</button>
      </div>`;
    document.body.appendChild(dialogo);
    dialogo.showModal();
    dialogo.addEventListener('close', () => dialogo.remove());

    dialogo.querySelector('#dlg-cerrar').addEventListener('click', () => dialogo.close());
    dialogo.querySelector('#dlg-guardar').addEventListener('click', async (e) => {
      const genero = dialogo.querySelector('input[name="g"]:checked')?.value;
      if (!genero || genero === p.genero) return dialogo.close();
      e.currentTarget.disabled = true;
      try {
        await api.corregir(p.id, { genero });
        dialogo.close();
        avisar('Género actualizado.');
        montar(raiz, { api, avisar, navegar });
      } catch (err) {
        avisar(err.message, 'error');
        e.currentTarget.disabled = false;
      }
    });
    dialogo.querySelector('#dlg-borrar').addEventListener('click', async (e) => {
      e.currentTarget.disabled = true;
      try {
        await api.borrar(p.id);
        dialogo.close();
        avisar('Prenda eliminada, junto con su miniatura.');
        montar(raiz, { api, avisar, navegar });
      } catch (err) {
        avisar(err.message, 'error');
        e.currentTarget.disabled = false;
      }
    });
  };
}
