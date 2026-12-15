/**
 * Prueba: ¿el motor de recomendación reproduce el outfit que una persona real se puso?
 *
 * Usa el MISMO código que el Worker (src/motor.ts + src/taxonomia.ts, empaquetado con
 * esbuild en bench/out/motor.mjs). Los casos vienen de los outfit reales de las fotos
 * de persona de Michael: 03-tecnico/bench/muestra-maik-2026-11-21/casos-personas.json
 *
 * Tres escenarios por foto:
 *   A. armario completo  -> ¿aparece el conjunto real entre las 20 combinaciones puntuadas? ¿en qué puesto?
 *   B. ablación          -> se quita una prenda y se mira qué arma el motor con el resto
 *   C. sin calzado       -> ¿avisa que falta el calzado? (la ruta de §4.3)
 *
 * Uso:  node bench/motor_real.mjs [ruta-casos.json]
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { recomendar, validarDeteccion, deltaE } from './out/motor.mjs';

const AQUI = dirname(fileURLToPath(import.meta.url));
const CASOS = process.argv[2] ?? resolve(AQUI, '../../03-tecnico/bench/muestra-maik-2026-11-21/casos-personas.json');
const SALIDA = resolve(AQUI, 'out/motor-real.json');

const datos = JSON.parse(readFileSync(CASOS, 'utf8'));

/** Convierte el listado del modelo en Prenda[] por el mismo camino que la app. */
function armarioDe(caso, quitar = null) {
  const prendas = [];
  let n = 0;
  for (const p of caso.prendas) {
    if (quitar && p.subcategoria === quitar) continue;
    const v = validarDeteccion({ ...p, confianza: p.confianza ?? 0.9 });
    if (v.error) continue;
    n += 1;
    prendas.push({ ...v, id: `p${n}-${v.subcategoria}` });
  }
  return prendas;
}

const mismo = (ids, otros) => ids.length === otros.length && ids.every((id) => otros.includes(id));
const cobertura = (ids, reales) => reales.filter((id) => ids.includes(id)).length;

/**
 * Replica las condiciones duras de §4.2 (motor.ts líneas 36-46 y 76-83) para decir cuál
 * incumple el conjunto real. Es SOLO diagnóstico: el motor no las reporta y quien decide
 * sigue siendo `recomendar()`.
 */
function diagnosticar(ps, clima) {
  const sup = ps.find((p) => p.categoria === 'superior' || p.categoria === 'completo');
  const inf = ps.find((p) => p.categoria === 'inferior');
  const cal = ps.find((p) => p.categoria === 'calzado');
  const fallas = [];
  if (sup && inf && Math.abs(sup.formalidad - inf.formalidad) > 2) {
    fallas.push(`formalidad superior/inferior ${sup.formalidad} contra ${inf.formalidad} (se tolera hasta 2)`);
  }
  if (cal) {
    const resto = ps.filter((p) => p.id !== cal.id);
    const prom = resto.reduce((s, p) => s + p.formalidad, 0) / resto.length;
    if (Math.abs(cal.formalidad - prom) > 1.5) {
      fallas.push(`calzado de formalidad ${cal.formalidad} contra ${prom.toFixed(2)} del resto (se tolera 1,5)`);
    }
  }
  const ests = ps.map((p) => p.estacion).filter((e) => e !== 'todo');
  if (ests.includes('verano') && ests.includes('invierno')) fallas.push('verano e invierno en el mismo conjunto');
  const cat = (c) => ps.filter((p) => p.categoria === c).length;
  const completos = cat('completo');
  if (!sup && !completos) fallas.push('el conjunto real no tiene prenda superior: solo capa exterior');
  if (!inf && !completos) fallas.push('el conjunto real no tiene prenda inferior en la foto');
  if (cat('superior') + completos > 1) {
    fallas.push(`tiene ${cat('superior') + completos} prendas de arriba y el motor arma una sola capa superior`);
  }
  if (cat('calzado') > 1) fallas.push('hay más de un calzado en el listado');
  const estacionClima = { calido: 'verano', templado: 'entretiempo', frio: 'invierno' }[clima];
  const fueraDeTemporada = ps.filter((p) => p.estacion !== 'todo' && p.estacion !== estacionClima);
  if (fueraDeTemporada.length) {
    fallas.push(`${fueraDeTemporada.map((p) => p.subcategoria).join(', ')} no pasa el filtro de clima (${clima})`);
  }
  const alto = ps.find((p) => p.categoria === 'superior');
  const bajo = ps.find((p) => p.categoria === 'inferior');
  if (alto && bajo && alto.color_primario && alto.color_primario === bajo.color_primario && alto.patron === bajo.patron) {
    const contrasta = cal?.color_primario ? deltaE(cal.color_primario, alto.color_primario) > 40 : false;
    if (!contrasta) fallas.push(`superior e inferior ${alto.color_primario}/${alto.patron} iguales y el calzado no contrasta`);
  }
  return fallas;
}

function correr(caso, armario) {
  const r = recomendar(armario, caso.ocasion, caso.clima, caso.perfil);
  return r;
}

const filas = [];
for (const caso of datos.casos) {
  const armario = armarioDe(caso);
  const reales = armario.map((p) => p.id);

  // A. armario completo
  const ra = correr(caso, armario);
  const puesto = ra.combinaciones.findIndex((c) => mismo(c.ids, reales));
  const top1 = ra.combinaciones[0];
  const fila = {
    foto: caso.foto,
    perfil: caso.perfil,
    ocasion: caso.ocasion,
    clima: caso.clima,
    prendas: armario.length,
    generadas: ra.generadas,
    relajado: ra.relajado,
    aviso: ra.aviso ?? null,
    real_en_top20: puesto >= 0,
    puesto_real: puesto < 0 ? null : puesto + 1,
    score_real: puesto < 0 ? null : ra.combinaciones[puesto].score,
    score_top1: top1?.score ?? null,
    top1_es_el_real: puesto === 0,
    cobertura_top1: top1 ? cobertura(top1.ids, reales) : 0,
    diagnostico: null,
  };
  if (puesto < 0) fila.diagnostico = diagnosticar(armario, caso.clima);

  // B. ablación: se quita la prenda de la categoría más externa (abrigo > calzado > superior
  // > inferior > completo), siempre que quede más de una prenda en el armario
  const orden = ['abrigo', 'calzado', 'superior', 'inferior', 'completo'];
  const categoriaFuera = orden.find((c) => armario.some((p) => p.categoria === c));
  const fuera = armario.length > 1 && categoriaFuera ? armario.find((p) => p.categoria === categoriaFuera) : null;
  if (fuera) {
    const recortado = armarioDe(caso, fuera.subcategoria);
    const restantes = recortado.map((p) => p.id);
    const rb = correr(caso, recortado);
    const top1b = rb.combinaciones[0];
    fila.ablacion = {
      quitada: `${fuera.subcategoria} ${fuera.color_primario}`,
      categoria_quitada: fuera.categoria,
      reproduccion_del_resto: top1b ? cobertura(top1b.ids, restantes) : 0,
      restantes: restantes.length,
      top1_completo: top1b ? mismo(top1b.ids, restantes) : false,
      top1: top1b ? top1b.ids.map((id) => {
        const p = recortado.find((q) => q.id === id);
        return p ? `${p.subcategoria}/${p.color_primario}` : id;
      }).join(' · ') : null,
      aviso: rb.aviso ?? null,
      relajado: rb.relajado,
    };
  }

  // C. sin calzado: la ruta de "falta"
  const sinCalzado = armario.filter((p) => p.categoria !== 'calzado');
  const rc = correr(caso, sinCalzado);
  const top1c = rc.combinaciones[0];
  fila.sin_calzado = {
    tenia_calzado: armario.some((p) => p.categoria === 'calzado'),
    avisa_falta: top1c ? !top1c.ids.some((id) => sinCalzado.find((p) => p.id === id)?.categoria === 'calzado') : false,
    top1: top1c ? top1c.ids.map((id) => {
      const p = sinCalzado.find((q) => q.id === id);
      return p ? `${p.subcategoria}/${p.color_primario}` : id;
    }).join(' · ') : null,
    aviso: rc.aviso ?? null,
  };

  filas.push(fila);
}

const n = filas.length;
const conTop = filas.filter((f) => f.real_en_top20);
const top1Real = filas.filter((f) => f.top1_es_el_real);
const sinCombos = filas.filter((f) => f.score_top1 === null);
const coberturaMedia = filas.reduce((s, f) => s + f.cobertura_top1 / Math.max(1, f.prendas), 0) / n;
const conAblacion = filas.filter((f) => f.ablacion);
const reproduccionMedia = conAblacion.reduce((s, f) => s + f.ablacion.reproduccion_del_resto / Math.max(1, f.ablacion.restantes), 0) / (conAblacion.length || 1);
const conCalzado = filas.filter((f) => f.sin_calzado.tenia_calzado);
const calzadoConRecomendacion = conCalzado.filter((f) => f.sin_calzado.top1 !== null);

const familias = {};
for (const f of filas) {
  for (const d of f.diagnostico ?? []) {
    const clave = d.startsWith('calzado de formalidad') ? 'calzado con formalidad lejana'
      : d.startsWith('formalidad superior/inferior') ? 'superior e inferior con formalidad lejana'
      : d.startsWith('superior e inferior') ? 'monocromático sin contraste en el calzado'
      : d.startsWith('el conjunto real no tiene prenda superior') ? 'sin prenda superior en la foto'
      : d.startsWith('el conjunto real no tiene prenda inferior') ? 'sin prenda inferior en la foto'
      : d.startsWith('tiene') ? 'más de una capa de arriba'
      : d.includes('no pasa el filtro de clima') ? 'abrigo fuera de temporada'
      : d;
    familias[clave] = (familias[clave] ?? 0) + 1;
  }
}

const resumen = {
  casos: n,
  real_en_top20: conTop.length,
  top1_es_el_real: top1Real.length,
  cobertura_media_top1: coberturaMedia,
  casos_sin_ninguna_combinacion: sinCombos.length,
  familias_de_falla: familias,
  ablaciones: conAblacion.length,
  reproduccion_media_del_resto: reproduccionMedia,
  ablacion_top1_completo: conAblacion.filter((f) => f.ablacion.top1_completo).length,
  casos_con_calzado: conCalzado.length,
  avisan_falta_calzado: calzadoConRecomendacion.filter((f) => f.sin_calzado.avisa_falta).length,
  calzado_evaluable: calzadoConRecomendacion.length,
  relajados: filas.filter((f) => f.relajado?.length).length,
  filas,
};

mkdirSync(dirname(SALIDA), { recursive: true });
writeFileSync(SALIDA, JSON.stringify(resumen, null, 2), 'utf8');

console.log(`casos: ${n}`);
for (const f of filas) {
  console.log(
    `${(f.real_en_top20 ? 'TOP' : ' --').padEnd(4)} ${f.foto.padEnd(14)} ${f.perfil} ${f.ocasion.padEnd(8)} ${f.clima.padEnd(9)}` +
    ` real=${f.real_en_top20 ? 'puesto ' + f.puesto_real + ' (' + f.score_real + ')' : 'fuera'} top1=${f.score_top1}` +
    ` cubre=${f.cobertura_top1}/${f.prendas}` +
    (f.ablacion ? ` | quito ${f.ablacion.quitada} -> ${f.ablacion.reproduccion_del_resto}/${f.ablacion.restantes}` : '') +
    (f.aviso ? ` | AVISO ${f.aviso}` : '') +
    (f.diagnostico?.length ? ` | POR QUE: ${f.diagnostico.join('; ')}` : ''),
  );
}
console.log(`\n== resumen`);
console.log(`   conjunto real dentro del top 20: ${conTop.length}/${n}`);
console.log(`   conjunto real como recomendación elegida: ${top1Real.length}/${n}`);
console.log(`   casos sin NINGUNA combinación (la app responde "sin_combinaciones"): ${sinCombos.length}/${n}`);
console.log(`   familias de falla: ${JSON.stringify(familias)}`);
console.log(`   cobertura media del top1 sobre el conjunto real: ${(coberturaMedia * 100).toFixed(0)}%`);
console.log(`   ablación: se reproduce el resto en el top1 ${resumen.ablacion_top1_completo}/${conAblacion.length} · retención media ${(reproduccionMedia * 100).toFixed(0)}%`);
console.log(`   sin calzado: avisa que falta ${resumen.avisan_falta_calzado}/${resumen.calzado_evaluable} de los que llegan a recomendación (de ${conCalzado.length} con calzado)`);
console.log(`   -> ${SALIDA}`);
