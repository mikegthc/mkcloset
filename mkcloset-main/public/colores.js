// Color de prenda → hex y contraste, para las miniaturas de las prendas sembradas.

export const HEX = {
  negro: '#111111', blanco: '#F7F7F7', gris: '#8A8A8A', beige: '#D9CBB3',
  marino: '#1B2A4A', azul: '#2A5BD7', celeste: '#8FC1E3', verde: '#2E8B57',
  oliva: '#6B7A3A', rojo: '#C62828', vino: '#6B1F2E', rosa: '#E39AB0',
  morado: '#6A3D9A', amarillo: '#F2C230', naranja: '#E0722A', marron: '#6B4A2F',
};

const luminancia = (hex) => {
  const h = hex.replace('#', '');
  const c = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};

/** Miniatura de respaldo: la prenda sin foto se dibuja como una ficha del color real. */
export const sinFoto = (prenda) => {
  const hex = HEX[prenda.color_primario] ?? '#8A8A8A';
  const tinta = luminancia(hex) > 0.45 ? '#1b1a18' : '#f6f2ea';
  return `<div class="sin-foto" style="background:${hex};color:${tinta}">
    <span>${prenda.subcategoria}</span>
  </div>`;
};

/**
 * Procedencia del dato de una prenda: de dónde salió cada etiqueta.
 * Es lo que la demo muestra en vez de dar por sentado que el armario es «verdad».
 */
export const procedencia = (prenda) => {
  if (prenda.origen === 'sembrado') return { texto: 'sembrado', clase: '' };
  if (prenda.corregida) return { texto: 'corregido', clase: 'usuario' };
  if (prenda.confianza === null || prenda.confianza === undefined) return { texto: 'sin dato del modelo', clase: '' };
  const pct = Math.round(prenda.confianza * 100);
  if (prenda.confianza < 0.7) return { texto: `dudó (${pct} %)`, clase: 'duda' };
  return { texto: `modelo ${pct} %`, clase: 'modelo' };
};

/** El chip ya armado, para meterlo en cualquier vista. */
export const chipProcedencia = (prenda) => {
  const p = procedencia(prenda);
  return `<span class="chip ${p.clase}">${p.texto}</span>`;
};
