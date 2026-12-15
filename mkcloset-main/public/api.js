// Las cinco llamadas a la API del Worker.

const pedir = async (ruta, opciones = {}) => {
  const r = await fetch(`/api${ruta}`, {
    credentials: 'same-origin',
    headers: opciones.body ? { 'Content-Type': 'application/json' } : {},
    ...opciones,
  });
  let datos = null;
  try { datos = await r.json(); } catch { datos = null; }
  if (!r.ok) {
    const e = new Error(datos?.error || `el servidor respondió ${r.status}`);
    e.status = r.status;
    e.codigo = datos?.codigo;
    e.datos = datos;
    throw e;
  }
  return datos;
};

export const yo = () => pedir('/yo');

export const registro = (cuerpo) => pedir('/registro', { method: 'POST', body: JSON.stringify(cuerpo) });

export const armario = () => pedir('/armario');

export const alta = (cuerpo) => pedir('/prenda', { method: 'POST', body: JSON.stringify(cuerpo) });

/** REQ-01: la detección no guarda; el guardado es una llamada aparte. */
export const detectar = (cuerpo) => pedir('/prenda/detectar', { method: 'POST', body: JSON.stringify(cuerpo) });

export const guardar = (cuerpo) => pedir('/prenda', { method: 'POST', body: JSON.stringify(cuerpo) });

export const detectarConjunto = (cuerpo) =>
  pedir('/prenda/conjunto/detectar', { method: 'POST', body: JSON.stringify(cuerpo) });

export const guardarConjunto = (cuerpo) =>
  pedir('/prenda/conjunto/guardar', { method: 'POST', body: JSON.stringify(cuerpo) });

export const altaConjunto = (cuerpo) => pedir('/prenda/conjunto', { method: 'POST', body: JSON.stringify(cuerpo) });

export const corregir = (id, cambios) => pedir(`/prenda/${id}`, { method: 'PATCH', body: JSON.stringify(cambios) });

/** Adjunta la miniatura recortada de una prenda que nació sin ella (alta de conjunto). */
export const miniaturaDe = (id, miniatura) =>
  pedir(`/prenda/${id}/miniatura`, { method: 'POST', body: JSON.stringify({ miniatura }) });

export const borrar = (id) => pedir(`/prenda/${id}`, { method: 'DELETE' });

export const outfit = (ocasion, clima, forzar = false, desde = 0) =>
  pedir('/outfit', { method: 'POST', body: JSON.stringify({ ocasion, clima, forzar, desde }) });

export const otra = (ocasion, clima, saltar) =>
  pedir(`/outfit/otra?ocasion=${encodeURIComponent(ocasion)}&clima=${encodeURIComponent(clima)}&saltar=${saltar}`);

export const cuenta = () => pedir('/cuenta');

export const borrarCuenta = () => pedir('/cuenta', { method: 'DELETE', body: JSON.stringify({ confirmar: 'BORRAR' }) });

export const salud = () => pedir('/salud');
