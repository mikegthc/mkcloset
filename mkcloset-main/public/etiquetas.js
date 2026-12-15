// REQ-13 y REQ-15: el valor guardado no es el que se muestra, y toda etiqueta
// técnica lleva su ayuda. Un solo lugar para las dos cosas.

export const FORMALIDAD = {
  1: 'Deportiva',
  2: 'Informal',
  3: 'Casual',
  4: 'Casual elegante',
  5: 'Etiqueta',
};

export const ESTACION = {
  verano: 'Cálido',
  entretiempo: 'Templado',
  invierno: 'Frío',
  todo: 'Todo el año',
};

/** Ayuda corta para cada campo que el usuario puede no entender. */
export const AYUDA = {
  formalidad: 'Deportiva es ropa de casa o de gimnasio; etiqueta es traje o vestido de fiesta.',
  estacion: 'Para qué clima sirve la prenda, no la temporada en que la compraste.',
  manga: 'Corta deja el brazo al aire; sisa es sin mangas.',
  largo: 'Corto queda sobre la rodilla; largo cubre el tobillo.',
  genero: 'El género para el que está cortada la prenda, no el de quien la usa.',
  patron: 'Textura es tejido con relieve y sin dibujo: punto, pana, encaje.',
};

export const formalidadTexto = (n) => FORMALIDAD[n] ?? String(n);
export const estacionTexto = (v) => ESTACION[v] ?? String(v);
