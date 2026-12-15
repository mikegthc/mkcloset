// Vista 0 — registro con código de acceso y consentimiento (§6)

export const TEXTO_CONSENTIMIENTO = `MkCloset es una demo de tesis. Guardamos tu perfil (género, rango de edad y ciudad), las miniaturas de tus prendas y el registro técnico de uso. Las fotos se envían a Google (Gemini, Estados Unidos) para analizarlas y no se conservan: solo queda una miniatura de 256 píxeles, que se borra a los 30 días o antes si la eliminás. No pedimos tu nombre, ni tu correo, ni tu ubicación. Puedes borrar cualquier prenda cuando quieras.`;

const sha256 = async (texto) => {
  const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(texto));
  return Array.from(new Uint8Array(b)).map((x) => x.toString(16).padStart(2, '0')).join('');
};

export default async function montar(raiz, { api, estado, avisar, navegar, refrescarPerfil }) {
  raiz.innerHTML = `
    <section class="tarjeta">
      <div class="encabezado">
        <h1>Tu armario, con una recomendación</h1>
        <p>Entra con el código que te entregaron. Después subes fotos de tu ropa y la app te arma un conjunto para la ocasión que elijas.</p>
      </div>

      <form id="form-registro" novalidate>
        <label class="campo">
          <span>Código de acceso</span>
          <input type="text" id="codigo" name="codigo" inputmode="latin" autocomplete="one-time-code"
                 autocapitalize="characters" maxlength="6" placeholder="ABC123" required>
        </label>

        <label class="campo">
          <span>Tu género</span>
          <div class="opciones">
            <input type="radio" name="genero" id="g-f" value="F"><label for="g-f">Femenino</label>
            <input type="radio" name="genero" id="g-m" value="M"><label for="g-m">Masculino</label>
          </div>
        </label>

        <label class="campo">
          <span>Rango de edad</span>
          <div class="opciones">
            <input type="radio" name="rango" id="r-1" value="18-24"><label for="r-1">18 a 24</label>
            <input type="radio" name="rango" id="r-2" value="25-30"><label for="r-2">25 a 30</label>
            <input type="radio" name="rango" id="r-3" value="31-40"><label for="r-3">31 a 40</label>
          </div>
        </label>

        <label class="campo">
          <span>Ciudad (opcional)</span>
          <input type="text" id="ciudad" name="ciudad" maxlength="60" placeholder="Quito">
        </label>

        <div class="consentimiento">
          <input type="checkbox" id="consentimiento" name="consentimiento">
          <span><label for="consentimiento">Acepto el uso de mis datos como se describe arriba.</label><br>${TEXTO_CONSENTIMIENTO}</span>
        </div>

        <div class="botones">
          <button class="primario" type="submit" id="btn-entrar">Entrar</button>
        </div>
      </form>
    </section>`;

  const form = raiz.querySelector('#form-registro');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const boton = raiz.querySelector('#btn-entrar');
    const codigo = raiz.querySelector('#codigo').value.trim().toUpperCase();
    const genero = raiz.querySelector('input[name="genero"]:checked')?.value;
    const rango = raiz.querySelector('input[name="rango"]:checked')?.value;
    const ciudad = raiz.querySelector('#ciudad').value.trim();
    const consentimiento = raiz.querySelector('#consentimiento').checked;

    if (!codigo) return avisar('Falta el código de acceso: está en la tarjeta que te dieron.', 'error');
    if (!consentimiento) return avisar('Para entrar hay que aceptar el consentimiento.', 'error');
    if (!rango) return avisar('Elige un rango de edad.', 'error');
    if (!genero) return avisar('Elige tu género: es lo que decide qué prendas entran en la recomendación.', 'error');

    boton.disabled = true;
    boton.textContent = 'Entrando…';
    try {
      await api.registro({
        codigo,
        genero,
        rango_etario: rango,
        ciudad,
        consentimiento,
        texto_consentimiento: TEXTO_CONSENTIMIENTO,
        texto_hash: await sha256(TEXTO_CONSENTIMIENTO),
      });
      await refrescarPerfil();
      avisar('Listo, ya puedes subir tu primera prenda.');
      navegar('alta');
    } catch (err) {
      avisar(err.message, 'error');
      boton.disabled = false;
      boton.textContent = 'Entrar';
    }
  });
}
