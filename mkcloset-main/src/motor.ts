// Motor de reglas determinista — ESPECIFICACIONES §4

import {
  BANDA_FORMALIDAD, Clima, Color, ESTACION_DE_CLIMA, NEUTROS, PATRONES_FUERTES,
  Prenda, deltaE, Ocasion, Estacion,
} from './taxonomia';

export interface Combinacion {
  ids: string[];
  score: number;
  desglose: { criterio: string; puntos: number }[];
}

export interface ResultadoMotor {
  combinaciones: Combinacion[];
  relajado: string[];
  descartadas: number;
  generadas: number;
  aviso?: string;
  /** Por qué se descartaron combinaciones en el escalón final. Sirve para explicar, no para puntuar. */
  motivos: { regla: Motivo | 'faltan_categorias'; cantidad: number }[];
  /** Categorías que faltan para poder armar algo (vacío si el problema es otro). */
  faltan: string[];
}

const formalidadProm = (ps: Prenda[]) => ps.reduce((s, p) => s + p.formalidad, 0) / ps.length;

const colores = (ps: Prenda[]): Color[] =>
  Array.from(new Set(ps.map((p) => p.color_primario).filter((c): c is Color => !!c)));

const puntosPatron = (ps: Prenda[]) =>
  ps.filter((p) => PATRONES_FUERTES.includes(p.patron)).length;

/** Motivos por los que una combinación se descarta. Se devuelven para poder explicarlos. */
export type Motivo =
  | 'formalidad_entre_capas'
  | 'formalidad_calzado'
  | 'estacion_opuesta'
  | 'dos_patrones'
  | 'una_sola_prenda'
  | 'mismo_color';

export interface Evaluacion {
  combinacion?: Combinacion;
  motivo?: Motivo;
}

const puntuar = (
  ps: Prenda[],
  estricto: { patron: boolean; pareja: number; calzado: number; monocromatico: boolean; clima: boolean },
): Evaluacion => {
  // REQ-03: un conjunto es de dos prendas o más. Un vestido solo no es un conjunto.
  if (ps.length < 2) return { motivo: 'una_sola_prenda' };

  const sup = ps.find((p) => p.categoria === 'superior' || p.categoria === 'completo');
  const inf = ps.find((p) => p.categoria === 'inferior');
  const cal = ps.find((p) => p.categoria === 'calzado');

  if (sup && inf && Math.abs(sup.formalidad - inf.formalidad) > estricto.pareja) {
    return { motivo: 'formalidad_entre_capas' };
  }

  if (cal) {
    const resto = ps.filter((p) => p.id !== cal.id);
    const prom = formalidadProm(resto);
    if (Math.abs(cal.formalidad - prom) > estricto.calzado) return { motivo: 'formalidad_calzado' };
  }

  // estación: verano con invierno en la misma combinación es imposible. Esta regla se relaja
  // JUNTO con el clima: si el escalón ya la desactivó (`estricto.clima === false`) el conjunto
  // se acepta y se penaliza, porque es preferible una respuesta con aviso que ninguna. Antes se
  // descartaba siempre y los cuatro escalones finales del motor no servían para nada: un armario
  // con una prenda de verano y una de invierno quedaba sin ninguna combinación posible.
  const ests = ps.map((p) => p.estacion).filter((e) => e !== 'todo') as Estacion[];
  const mezclaEstaciones = ests.includes('verano') && ests.includes('invierno');
  if (mezclaEstaciones && estricto.clima) return { motivo: 'estacion_opuesta' };


  const desglose: { criterio: string; puntos: number }[] = [];
  const cs = colores(ps);
  let score = 0;

  const hayNeutro = cs.some((c) => NEUTROS.includes(c));
  if (hayNeutro) { score += 2; desglose.push({ criterio: 'neutro presente', puntos: 2 }); }

  if (cs.length >= 2) {
    const pares: number[] = [];
    for (let i = 0; i < cs.length; i++) for (let j = i + 1; j < cs.length; j++) pares.push(deltaE(cs[i], cs[j]));
    const min = Math.min(...pares), max = Math.max(...pares);
    const noNeutros = cs.filter((c) => !NEUTROS.includes(c));
    if (max <= 12) { score += 2; desglose.push({ criterio: 'armonía monocromática', puntos: 2 }); }
    else if (max <= 40) { score += 1.5; desglose.push({ criterio: 'armonía análoga', puntos: 1.5 }); }
    else if (min > 40 && noNeutros.length >= 2) { score += 1; desglose.push({ criterio: 'contraste complementario', puntos: 1 }); }
  }

  const forms = ps.map((p) => p.formalidad);
  if (new Set(forms).size === 1) { score += 1.5; desglose.push({ criterio: 'formalidad pareja', puntos: 1.5 }); }

  const noNeutros = Array.from(new Set(cs.filter((c) => !NEUTROS.includes(c))));
  if (noNeutros.length > 2) { score -= 1.5; desglose.push({ criterio: 'más de dos colores no neutros', puntos: -1.5 }); }

  if (puntosPatron(ps) >= 2) {
    if (estricto.patron) return { motivo: 'dos_patrones' };
    score -= 2; desglose.push({ criterio: 'dos o más patrones fuertes', puntos: -2 });
  }

  // mismo color y mismo patrón en superior e inferior: en los escalones estrictos solo se
  // acepta si el calzado contrasta; en los últimos se penaliza en vez de descartar
  const alto = ps.find((p) => p.categoria === 'superior');
  const bajo = ps.find((p) => p.categoria === 'inferior');
  if (alto && bajo && alto.color_primario && bajo.color_primario
      && alto.color_primario === bajo.color_primario && alto.patron === bajo.patron) {
    const contrasta = cal?.color_primario ? deltaE(cal.color_primario, alto.color_primario) > 40 : false;
    if (!contrasta) {
      if (!estricto.monocromatico) return { motivo: 'mismo_color' };
      score -= 1.5; desglose.push({ criterio: 'monocromático sin contraste en el calzado', puntos: -1.5 });
    }
  }

  if (mezclaEstaciones) {
    score -= 1;
    desglose.push({ criterio: 'mezcla de estaciones (se penaliza, no se descarta)', puntos: -1 });
  }

  const corregidas = ps.filter((p) => p.corregida).length;
  if (corregidas) { score += 0.3 * corregidas; desglose.push({ criterio: 'prenda elegida por el usuario', puntos: 0.3 * corregidas }); }

  return { combinacion: { ids: ps.map((p) => p.id), score: Math.round(score * 100) / 100, desglose } };
};

export const recomendar = (
  armario: Prenda[],
  ocasion: Ocasion,
  clima: Clima,
  generoPerfil: 'M' | 'F',
): ResultadoMotor => {
  // 1. género del perfil: se aplica siempre, nunca se relaja
  const porGenero = armario.filter((p) => p.genero === generoPerfil || p.genero === 'unisex');

  const [lo, hi] = BANDA_FORMALIDAD[ocasion];
  const estacionClima = ESTACION_DE_CLIMA[clima];

  // Orden de relajación de §4.3: patrón → formalidad → clima. Género y estación base nunca.
  // Los cuatro últimos escalones existen para no dejar al usuario sin ninguna respuesta
  // cuando su conjunto es legítimo pero la regla estricta lo rechaza (medido en
  // 03-tecnico/bench/muestra-maik-2026-11-21/RESULTADO-MOTOR.md).
  const escalones: {
    patron: boolean; pareja: number; tol: number; clima: boolean;
    calzado: number; monocromatico: boolean; etiqueta: string | null;
  }[] = [
    { patron: true, pareja: 1, tol: 1, clima: true, calzado: 1.5, monocromatico: false, etiqueta: null },
    { patron: false, pareja: 1, tol: 1, clima: true, calzado: 1.5, monocromatico: false, etiqueta: 'patrón' },
    { patron: false, pareja: 2, tol: 1, clima: true, calzado: 1.5, monocromatico: false, etiqueta: 'formalidad (diferencia de 2 entre superior e inferior)' },
    { patron: false, pareja: 2, tol: 2, clima: true, calzado: 1.5, monocromatico: false, etiqueta: 'formalidad (tolerancia ±2 en la banda)' },
    { patron: false, pareja: 2, tol: 2, clima: false, calzado: 1.5, monocromatico: false, etiqueta: 'clima' },
    { patron: false, pareja: 3, tol: 2, clima: false, calzado: 1.5, monocromatico: false, etiqueta: 'formalidad (diferencia de 3 entre superior e inferior)' },
    { patron: false, pareja: 3, tol: 2, clima: false, calzado: 2.5, monocromatico: false, etiqueta: 'formalidad del calzado' },
    { patron: false, pareja: 3, tol: 2, clima: false, calzado: 2.5, monocromatico: true, etiqueta: 'monocromático (se penaliza, no se descarta)' },
  ];

  let relajado: string[] = [];
  let puntuadas: Combinacion[] = [];
  let generadas = 0;
  let descartadas = 0;
  let candidatas: Prenda[] = [];
  let motivos: { regla: Motivo | 'faltan_categorias'; cantidad: number }[] = [];
  let faltan: string[] = [];

  for (const paso of escalones) {
    candidatas = porGenero.filter(
      (p) => p.formalidad >= lo - paso.tol && p.formalidad <= hi + paso.tol,
    );
    if (paso.clima) candidatas = candidatas.filter((p) => p.estacion === estacionClima || p.estacion === 'todo');

    const superiores = candidatas.filter((p) => p.categoria === 'superior');
    const inferiores = candidatas.filter((p) => p.categoria === 'inferior');
    const completos = candidatas.filter((p) => p.categoria === 'completo');
    const calzados = candidatas.filter((p) => p.categoria === 'calzado');
    const abrigos = candidatas.filter((p) => p.categoria === 'abrigo');

    const conjuntos: Prenda[][] = [];
    const conAbrigo = (base: Prenda[]) => {
      conjuntos.push(base);
      for (const a of abrigos) conjuntos.push([...base, a]);
    };
    for (const s of superiores) for (const i of inferiores) for (const c of calzados) conAbrigo([s, i, c]);
    for (const v of completos) for (const c of calzados) conAbrigo([v, c]);
    // sin calzado: se recomienda el conjunto y se dice qué falta (§4.3). El abrigo también
    // cuenta acá: una persona sin zapatos en la foto puede llevar chaqueta.
    if (calzados.length === 0) {
      for (const s of superiores) for (const i of inferiores) conAbrigo([s, i]);
      // REQ-03: un completo solo (un vestido sin zapatos) no es un conjunto; únicamente entra
      // acompañado de un abrigo, que ya lo convierte en dos prendas.
      for (const v of completos) for (const a of abrigos) conjuntos.push([v, a]);
    }

    generadas = conjuntos.length;
    puntuadas = [];
    descartadas = 0;
    const cuenta: Record<string, number> = {};
    for (const ps of conjuntos) {
      const r = puntuar(ps, paso);
      if (r.combinacion) puntuadas.push(r.combinacion);
      else {
        descartadas++;
        const m = r.motivo as string;
        cuenta[m] = (cuenta[m] ?? 0) + 1;
      }
    }
    motivos = Object.entries(cuenta)
      .map(([regla, cantidad]) => ({ regla: regla as Motivo, cantidad }))
      .sort((a, b) => b.cantidad - a.cantidad);

    if (puntuadas.length) {
      if (paso.etiqueta) relajado = [paso.etiqueta];
      faltan = [];   // había categorías bloqueadas en un escalón anterior: ya no falta nada
      break;
    }

    // por qué no se generó nada: categorías que faltan para armar un conjunto
    faltan = [];
    if (completos.length === 0) {
      if (superiores.length === 0) faltan.push('una prenda de arriba');
      if (inferiores.length === 0) faltan.push('una prenda de abajo');
    }
    // REQ-03: sin calzado no hay conjunto cerrado. Se dice explícitamente qué falta.
    if (calzados.length === 0) faltan.push('el calzado');
    if (faltan.length) motivos = [{ regla: 'faltan_categorias', cantidad: faltan.length }];
  }

  puntuadas.sort((a, b) => b.score - a.score
    || (clima === 'calido' ? a.ids.length - b.ids.length : b.ids.length - a.ids.length));
  const top = puntuadas.slice(0, 20);

  let aviso: string | undefined;
  if (porGenero.length === 0 && armario.length > 0) {
    aviso = 'el armario cargado no corresponde al perfil: todas las prendas son del otro género';
  } else if (armario.length === 0) {
    aviso = 'el armario está vacío';
  } else if (porGenero.length < 2) {
    aviso = 'el armario necesita al menos un superior y un inferior (o un completo)';
  }

  return { combinaciones: top, relajado, descartadas, generadas, aviso, motivos, faltan };
};

/**
 * REQ-02 — variedad de las alternativas.
 *
 * El motor puntúa todas las combinaciones y devuelve las 20 mejores, pero esas 20 repiten las
 * mismas prendas: con 3 camisas, 2 pantalones y 2 zapatos, la camisa blanca aparece en 8 de las
 * 20. «Otra opción» entonces parece no cambiar nada.
 *
 * `diversificar` recorre la lista en orden de puntaje y acepta una combinación solo si NINGUNA
 * de sus prendas llegó ya a `tope` apariciones en lo aceptado. Con tope 3, ninguna prenda se
 * ofrece más de tres veces y las alternativas son conjuntos realmente distintos.
 */
export const TOPE_APARICIONES = 3;

export const diversificar = (combinaciones: Combinacion[], tope = TOPE_APARICIONES): Combinacion[] => {
  const usos = new Map<string, number>();
  const salida: Combinacion[] = [];
  for (const c of combinaciones) {
    if (c.ids.some((id) => (usos.get(id) ?? 0) >= tope)) continue;
    salida.push(c);
    for (const id of c.ids) usos.set(id, (usos.get(id) ?? 0) + 1);
  }
  return salida;
};

/** Justificación determinista: el respaldo que garantiza que la demo nunca queda muda. */
export const justificarPorPlantilla = (
  combinacion: Combinacion,
  armario: Prenda[],
  ocasion: Ocasion,
  clima: Clima,
  falta: string[],
): string => {
  const porId = new Map(armario.map((p) => [p.id, p]));
  const ps = combinacion.ids.map((id) => porId.get(id)).filter((p): p is Prenda => !!p);
  const nombres = ps.map((p) => `${p.subcategoria} ${p.color_primario ?? ''}`.trim());
  const neutro = ps.find((p) => p.color_primario && NEUTROS.includes(p.color_primario));
  const oc = { casual: 'un plan casual', laboral: 'un día de trabajo', formal: 'una ocasión formal' }[ocasion];
  const cl = {
    calido: 'hace calor, así que la base es liviana',
    templado: 'el clima templado aguanta capas',
    frio: 'con frío conviene la capa exterior',
  }[clima];
  const frase1 = `Para ${oc} te propongo ${nombres.slice(0, -1).join(', ')}${nombres.length > 1 ? ' y ' + nombres[nombres.length - 1] : nombres[0]}.`;
  const frase2 = neutro
    ? `El ${neutro.color_primario} hace de neutro y ordena el resto de los colores.`
    : 'Los colores se sostienen entre sí sin competir.';
  const frase3 = falta.length
    ? `Te falta ${falta.join(' y ')} para cerrar el conjunto.`
    : `La formalidad queda pareja para ${oc}; ${cl}.`;
  return [frase1, frase2, frase3].join(' ');
};
