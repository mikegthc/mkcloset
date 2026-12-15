// Taxonomía cerrada y utilidades de color — ESPECIFICACIONES §2.1, §2.2, §2.4

export type Categoria = 'superior' | 'inferior' | 'completo' | 'calzado' | 'abrigo';
export type Genero = 'M' | 'F' | 'unisex';
export type Ocasion = 'casual' | 'laboral' | 'formal';
export type Clima = 'calido' | 'templado' | 'frio';
export type Estacion = 'verano' | 'entretiempo' | 'invierno' | 'todo';

export const CATEGORIAS: Record<Categoria, string[]> = {
  superior: ['camisa', 'blusa', 'camiseta', 'sueter', 'polera'],
  inferior: ['pantalon', 'jeans', 'falda', 'short'],
  completo: ['vestido', 'enterizo'],
  calzado: ['zapato', 'zapatilla', 'bota', 'sandalia'],
  abrigo: ['chaqueta', 'abrigo', 'blazer', 'saco'],
};

export const COLORES = [
  'negro', 'blanco', 'gris', 'beige', 'marino', 'azul', 'celeste', 'verde',
  'oliva', 'rojo', 'vino', 'rosa', 'morado', 'amarillo', 'naranja', 'marron',
] as const;
export type Color = (typeof COLORES)[number];

export const PATRONES = ['liso', 'rayas', 'cuadros', 'floral', 'geometrico', 'animal', 'textura'] as const;

export const NEUTROS: Color[] = ['negro', 'blanco', 'gris', 'beige', 'marino'];
export const PATRONES_FUERTES = ['rayas', 'cuadros', 'floral', 'geometrico', 'animal'];

const HEX: Record<Color, string> = {
  negro: '#111111', blanco: '#F7F7F7', gris: '#8A8A8A', beige: '#D9CBB3',
  marino: '#1B2A4A', azul: '#2A5BD7', celeste: '#8FC1E3', verde: '#2E8B57',
  oliva: '#6B7A3A', rojo: '#C62828', vino: '#6B1F2E', rosa: '#E39AB0',
  morado: '#6A3D9A', amarillo: '#F2C230', naranja: '#E0722A', marron: '#6B4A2F',
};

export interface Lab { L: number; a: number; b: number }

const hexALab = (hex: string): Lab => {
  const h = hex.replace('#', '');
  const lin = (v: number) => {
    const c = v / 255;
    return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  };
  const r = lin(parseInt(h.slice(0, 2), 16));
  const g = lin(parseInt(h.slice(2, 4), 16));
  const b = lin(parseInt(h.slice(4, 6), 16));
  // sRGB → XYZ (D65), normalizado al blanco
  const X = (r * 0.4124564 + g * 0.3575761 + b * 0.1804375) / 0.95047;
  const Y = r * 0.2126729 + g * 0.7151522 + b * 0.0721750;
  const Z = (r * 0.0193339 + g * 0.1191920 + b * 0.9503041) / 1.08883;
  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const fx = f(X), fy = f(Y), fz = f(Z);
  return { L: 116 * fy - 16, a: 500 * (fx - fy), b: 200 * (fy - fz) };
};

export const LAB = Object.fromEntries(COLORES.map((c) => [c, hexALab(HEX[c])])) as Record<Color, Lab>;

export const deltaE = (c1: Color, c2: Color): number => {
  const p = LAB[c1], q = LAB[c2];
  return Math.sqrt((p.L - q.L) ** 2 + (p.a - q.a) ** 2 + (p.b - q.b) ** 2);
};

/** Formalidad y estación por defecto cuando el modelo no devuelve un valor usable (§2.4). */
export const DEFAULTS: Record<string, { formalidad: number; estacion: Estacion }> = {
  camisa: { formalidad: 4, estacion: 'todo' },
  blusa: { formalidad: 4, estacion: 'todo' },
  camiseta: { formalidad: 1, estacion: 'todo' },
  sueter: { formalidad: 3, estacion: 'entretiempo' },
  polera: { formalidad: 2, estacion: 'todo' },
  pantalon: { formalidad: 4, estacion: 'todo' },
  jeans: { formalidad: 3, estacion: 'todo' },
  falda: { formalidad: 3, estacion: 'todo' },
  short: { formalidad: 2, estacion: 'verano' },
  vestido: { formalidad: 5, estacion: 'todo' },
  enterizo: { formalidad: 4, estacion: 'todo' },
  zapato: { formalidad: 4, estacion: 'todo' },
  zapatilla: { formalidad: 1, estacion: 'todo' },
  bota: { formalidad: 3, estacion: 'invierno' },
  sandalia: { formalidad: 2, estacion: 'verano' },
  chaqueta: { formalidad: 2, estacion: 'entretiempo' },
  abrigo: { formalidad: 4, estacion: 'invierno' },
  blazer: { formalidad: 5, estacion: 'todo' },
  saco: { formalidad: 4, estacion: 'entretiempo' },
};

export const BANDA_FORMALIDAD: Record<Ocasion, [number, number]> = {
  casual: [1, 2],
  laboral: [3, 4],
  // «Formal» arrancaba en 5 (etiqueta) y sólo aceptaba ropa de gala: un armario normal quedaba
  // sin ninguna prenda de arriba que entrara. Desde 4 abarca también «casual elegante», que es
  // lo que se lleva a un evento formal, y sigue excluyendo lo informal.
  formal: [4, 5],
};

export const ESTACION_DE_CLIMA: Record<Clima, Estacion> = {
  calido: 'verano',
  templado: 'entretiempo',
  frio: 'invierno',
};

export const categoriaDe = (sub: string): Categoria | null => {
  for (const [cat, subs] of Object.entries(CATEGORIAS)) {
    if (subs.includes(sub)) return cat as Categoria;
  }
  return null;
};

export interface Prenda {
  id: string;
  categoria: Categoria;
  subcategoria: string;
  genero: Genero;
  color_primario: Color | null;
  color_secundario: Color | null;
  patron: string;
  formalidad: number;
  estacion: Estacion;
  manga?: string | null;
  largo?: string | null;
  confianza?: number | null;
  corregida: boolean;
  origen?: string;
  miniatura?: string | null;
  incompleta?: boolean;
}

export interface Deteccion {
  categoria?: string;
  subcategoria?: string;
  genero?: string;
  color_primario?: string;
  color_secundario?: string | null;
  patron?: string;
  formalidad?: number;
  estacion?: string;
  manga?: string;
  largo?: string;
  confianza?: number;
  notas?: string;
  /** Rectángulo de la prenda en la foto, normalizado 0-1000: [ymin, xmin, ymax, xmax]. */
  box_2d?: number[];
  /** El modelo descarta la foto: no hay prenda, o hay algo que el armario no maneja (REQ-06). */
  error?: string;
}

export interface PrendaValidada {
  categoria: Categoria;
  subcategoria: string;
  genero: Genero | null;
  color_primario: Color | null;
  color_secundario: Color | null;
  patron: string;
  formalidad: number;
  estacion: Estacion;
  manga: string;
  largo: string;
  confianza: number;
  incompleta: boolean;
  faltantes: string[];
  notas: string;
  default_aplicado: string[];
  /** Caja ya validada, para recortar la miniatura en el navegador. `null` si el modelo no la dio. */
  box: [number, number, number, number] | null;
}

/**
 * Valida la caja del modelo antes de devolverla al cliente.
 * El contrato es [ymin, xmin, ymax, xmax] en escala 0-1000; cualquier cosa fuera de eso
 * —desordenada, vacía, degenerada o fuera de rango— se descarta: sin caja la prenda se
 * guarda igual y el armario muestra la ficha de color, nunca un recorte inventado.
 */
export const cajaValida = (b: unknown): [number, number, number, number] | null => {
  if (!Array.isArray(b) || b.length !== 4) return null;
  const n = b.map((v) => Number(v));
  if (!n.every((v) => Number.isFinite(v))) return null;
  const [ymin, xmin, ymax, xmax] = n;
  if (Math.min(...n) < 0 || Math.max(...n) > 1000) return null;
  const alto = ymax - ymin, ancho = xmax - xmin;
  if (alto < 30 || ancho < 30) return null;
  return [ymin, xmin, ymax, xmax];
};

/** Aplica §2.3: recorta, valida contra la taxonomía y marca lo que hay que preguntar. */
export const validarDeteccion = (d: Deteccion): PrendaValidada | { error: 'no_es_prenda' | 'fuera_de_taxonomia' } => {
  if (d.error === 'no_es_prenda') return { error: 'no_es_prenda' };
  // REQ-06: gorras, bufandas, bolsos, joyas y prendas que la taxonomía no maneja no se
  // guardan «como camiseta»: se descartan con un mensaje que el usuario puede accionar.
  if (d.error === 'fuera_de_taxonomia') return { error: 'fuera_de_taxonomia' };
  const faltantes: string[] = [];
  const default_aplicado: string[] = [];

  const sub = String(d.subcategoria ?? '').trim().toLowerCase();
  const cat = categoriaDe(sub);
  if (!cat) faltantes.push('subcategoria');

  const genero = d.genero === 'M' || d.genero === 'F' || d.genero === 'unisex' ? d.genero : null;
  if (!genero) faltantes.push('genero');

  const color = d.color_primario && (COLORES as readonly string[]).includes(d.color_primario)
    ? (d.color_primario as Color) : null;
  if (!color) faltantes.push('color_primario');

  const secundario = d.color_secundario && (COLORES as readonly string[]).includes(d.color_secundario)
    ? (d.color_secundario as Color) : null;

  const patron = d.patron && PATRONES.includes(d.patron as never) ? d.patron : 'liso';
  if (!d.patron || !PATRONES.includes(d.patron as never)) default_aplicado.push('patron');

  const def = DEFAULTS[sub] ?? { formalidad: 3, estacion: 'todo' as Estacion };

  let formalidad = Number(d.formalidad);
  if (!Number.isFinite(formalidad) || formalidad < 1 || formalidad > 5) {
    formalidad = def.formalidad;
    default_aplicado.push('formalidad');
  } else formalidad = Math.min(5, Math.max(1, Math.round(formalidad)));

  const estaciones = ['verano', 'entretiempo', 'invierno', 'todo'];
  let estacion = d.estacion as Estacion;
  if (!estaciones.includes(estacion)) {
    estacion = def.estacion;
    default_aplicado.push('estacion');
  }

  const confianza = Number.isFinite(Number(d.confianza)) ? Math.min(1, Math.max(0, Number(d.confianza))) : 0;
  if (confianza < 0.6) faltantes.push('confirmacion');

  return {
    categoria: (cat ?? 'superior') as Categoria,
    subcategoria: cat ? sub : '',
    genero,
    color_primario: color,
    color_secundario: secundario,
    patron,
    formalidad,
    estacion,
    manga: d.manga ?? 'n/a',
    largo: d.largo ?? 'n/a',
    confianza,
    incompleta: faltantes.length > 0,
    faltantes,
    notas: d.notas ?? '',
    default_aplicado,
    box: cajaValida(d.box_2d),
  };
};
