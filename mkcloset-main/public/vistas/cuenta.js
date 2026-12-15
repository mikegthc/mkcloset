// Vista 4 — Mi Cuenta: qué sabe la app del usuario y borrado total (REQ-11)

const RANGO = { '18-24': '18 a 24 años', '25-30': '25 a 30 años', '31-40': '31 a 40 años' };

export default async function montar(raiz, { api, avisar, navegar }) {
  raiz.innerHTML = `<section class="tarjeta"><div class="cargando"><span class="punto"></span> abriendo tu cuenta…</div></section>`;

  let d;
  try {
    d = await api.cuenta();
  } catch (err) {
    raiz.innerHTML = `<section class="tarjeta"><h1>No se pudo abrir la cuenta</h1><p>${err.message}</p></section>`;
    return;
  }

  const p = d.perfil ?? {};
  const c = d.consentimiento ?? {};

  raiz.innerHTML = `
    <section class="tarjeta plana">
      <div class="encabezado">
        <h1>Mi cuenta</h1>
        <p>Esto es todo lo que la app guarda de ti. Nada más, y nada se comparte con terceros.</p>
      </div>

      <dl class="datos-cuenta">
        <dt>Alias</dt><dd>${p.alias ?? '—'}</dd>
        <dt>Perfil</dt><dd>${p.genero === 'F' ? 'Femenino' : 'Masculino'} · ${RANGO[p.rango_etario] ?? p.rango_etario ?? '—'}${p.ciudad ? ' · ' + p.ciudad : ''}</dd>
        <dt>Consentimiento</dt><dd>Versión ${c.version ?? '—'}${c.aceptado_en ? ', aceptado el ' + new Date(c.aceptado_en).toLocaleDateString('es-EC') : ''}</dd>
        <dt>Prendas</dt><dd>${d.prendas}</dd>
        <dt>Outfits</dt><dd>${d.outfits}</dd>
        <dt>Eventos de uso</dt><dd>${d.eventos}</dd>
      </dl>

      <p class="texto-suave">Las fotos no se guardan en ningún momento: el servidor las descarta después de leerlas
      y solo queda la miniatura recortada que ves en el armario.</p>

      <h2 style="margin-top:26px">Borrar todo</h2>
      <p>Se borran tus prendas, tus miniaturas, tus outfits, el registro de uso, el consentimiento y la cuenta.
      No se puede deshacer.</p>
      <label class="campo"><span>Escribe BORRAR para confirmar</span>
        <input type="text" id="confirmar" autocomplete="off" placeholder="BORRAR">
      </label>
      <div class="botones">
        <button class="peligro" type="button" id="btn-borrar" disabled>Borrar mi cuenta</button>
      </div>
      <p class="texto-suave" id="resultado" role="status"></p>
    </section>`;

  const campo = raiz.querySelector('#confirmar');
  const boton = raiz.querySelector('#btn-borrar');
  campo.addEventListener('input', () => {
    boton.disabled = campo.value.trim().toUpperCase() !== 'BORRAR';
  });

  boton.addEventListener('click', async () => {
    boton.disabled = true;
    boton.textContent = 'Borrando…';
    try {
      const r = await api.borrarCuenta();
      const total = Object.values(r.borrado ?? {}).reduce((a, b) => a + b, 0);
      avisar(`Cuenta borrada: ${total} registros eliminados.`);
      setTimeout(() => { location.hash = '#/registro'; location.reload(); }, 1200);
    } catch (err) {
      avisar(err.message, 'error');
      boton.disabled = false;
      boton.textContent = 'Borrar mi cuenta';
    }
  });
}
