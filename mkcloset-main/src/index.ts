// MkCloset — Worker: API + estáticos. Rutas de ESPECIFICACIONES §6 y §7.

import { analizarConjunto, analizarPrenda, redactarOutfit } from './gemini';
import { recomendar, justificarPorPlantilla, diversificar } from './motor';
import type { ResultadoMotor } from './motor';
import {
  BANDA_FORMALIDAD, CATEGORIAS, Clima, COLORES, Color, ESTACION_DE_CLIMA, Estacion, Genero, NEUTROS, Ocasion,
  PATRONES, Prenda, PrendaValidada, categoriaDe, validarDeteccion,
} from './taxonomia';

export interface Env {
  DB: D1Database;
  ASSETS: Fetcher;
  GEMINI_API_KEY: string;
  SECRET: string;
  MODELO_VISION: string;
  MODELO_TEXTO: string;
  RESOLUCION_VISION: string;
  LIMITE_HORA: string;
  LIMITE_DIA: string;
  VERSION_CONSENTIMIENTO: string;
}

const json = (d: unknown, status = 200, extra: Record<string, string> = {}) =>
  new Response(JSON.stringify(d), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...extra },
  });

const error = (mensaje: string, status = 400, codigo?: string) =>
  json({ error: mensaje, codigo: codigo ?? null }, status);

const ahora = () => new Date().toISOString();
const nuevoId = (prefijo: string) => `${prefijo}_${crypto.randomUUID().slice(0, 8)}`;

const generarCodigo = () => {
  const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.getRandomValues(new Uint8Array(6));
  return Array.from(bytes).map((b) => abc[b % abc.length]).join('');
};

// ---------- sesión firmada ----------

const b64url = (buf: ArrayBuffer) =>
  btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

const hmac = async (env: Env, dato: string) => {
  const k = await crypto.subtle.importKey(
    'raw', new TextEncoder().encode(env.SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'],
  );
  return b64url(await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(dato)));
};

const sha256 = async (dato: string) => {
  const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(dato));
  return Array.from(new Uint8Array(h)).map((b) => b.toString(16).padStart(2, '0')).join('');
};

const cookie = (request: Request, nombre: string): string | null => {
  const c = request.headers.get('Cookie') ?? '';
  const m = c.match(new RegExp(`(?:^|;\\s*)${nombre}=([^;]+)`));
  return m ? decodeURIComponent(m[1]) : null;
};

const usuarioDe = async (request: Request, env: Env): Promise<string | null> => {
  const valor = cookie(request, 'mk_sid');
  if (!valor) return null;
  const [id, firma] = valor.split('.');
  if (!id || !firma) return null;
  const esperado = await hmac(env, id);
  if (esperado !== firma) return null;
  return id;
};

const ponerSesion = (request: Request, id: string, firma: string) => {
  const seguro = new URL(request.url).protocol === 'https:' ? ' Secure;' : '';
  return `mk_sid=${id}.${firma}; HttpOnly;${seguro} SameSite=Lax; Path=/; Max-Age=2592000`;
};

// ---------- límite por validador (§7) ----------

const limitar = async (env: Env, usuarioId: string, ruta: string): Promise<Response | null> => {
  const hora = new Date(Date.now() - 3600_000).toISOString();
  const dia = new Date(Date.now() - 86400_000).toISOString();
  const h = await env.DB.prepare('SELECT COUNT(*) AS n FROM peticion WHERE usuario_id = ? AND creado_en > ?')
    .bind(usuarioId, hora).first<{ n: number }>();
  if ((h?.n ?? 0) >= Number(env.LIMITE_HORA)) {
    return json({ error: 'demasiadas peticiones en la última hora', codigo: 'limite_hora', reintentar_en: 600 }, 429,
      { 'Retry-After': '600' });
  }
  const d = await env.DB.prepare('SELECT COUNT(*) AS n FROM peticion WHERE usuario_id = ? AND creado_en > ?')
    .bind(usuarioId, dia).first<{ n: number }>();
  if ((d?.n ?? 0) >= Number(env.LIMITE_DIA)) {
    return json({ error: 'límite diario alcanzado, se reinicia mañana', codigo: 'limite_dia', reintentar_en: 3600 }, 429,
      { 'Retry-After': '3600' });
  }
  await env.DB.prepare('INSERT INTO peticion (usuario_id, ruta, creado_en) VALUES (?,?,?)')
    .bind(usuarioId, ruta, ahora()).run();
  return null;
};

const evento = async (
  env: Env, usuarioId: string | null, tipo: string,
  datos: { detalle?: string | null; ms?: number; modelo?: string; tokens_in?: number; tokens_out?: number; acierto?: number | null } = {},
) => {
  await env.DB.prepare(
    'INSERT INTO evento (usuario_id, tipo, detalle, ms, modelo, tokens_in, tokens_out, acierto, creado_en) VALUES (?,?,?,?,?,?,?,?,?)',
  ).bind(usuarioId, tipo, datos.detalle ?? null, datos.ms ?? null, datos.modelo ?? null,
    datos.tokens_in ?? null, datos.tokens_out ?? null, datos.acierto ?? null, ahora()).run();
};

// ---------- fila → prenda ----------

interface FilaPrenda {
  id: string; categoria: string; subcategoria: string; genero: string;
  color_primario: string | null; color_secundario: string | null; patron: string;
  formalidad: number; estacion: string; manga: string | null; largo: string | null;
  confianza: number | null; corregida: number; origen: string; miniatura: string | null;
}

const aPrenda = (f: FilaPrenda): Prenda => ({
  id: f.id,
  categoria: f.categoria as Prenda['categoria'],
  subcategoria: f.subcategoria,
  genero: f.genero as Genero,
  color_primario: f.color_primario as Color | null,
  color_secundario: f.color_secundario as Color | null,
  patron: f.patron,
  formalidad: f.formalidad,
  estacion: f.estacion as Estacion,
  manga: f.manga,
  largo: f.largo,
  confianza: f.confianza,
  corregida: !!f.corregida,
  origen: f.origen,
  miniatura: f.miniatura,
});

const leerArmario = async (env: Env, usuarioId: string) => {
  const r = await env.DB.prepare(
    'SELECT id, categoria, subcategoria, genero, color_primario, color_secundario, patron, formalidad, estacion, manga, largo, confianza, corregida, origen, miniatura FROM prenda WHERE usuario_id = ? ORDER BY creada_en DESC',
  ).bind(usuarioId).all<FilaPrenda>();
  return (r.results ?? []).map(aPrenda);
};

const hashArmario = (ps: Prenda[]) =>
  sha256(ps.map((p) => `${p.id}:${p.corregida ? 1 : 0}`).sort().join('|'));

// ---------- rutas ----------

const registro = async (request: Request, env: Env) => {
  const b = await request.json<any>().catch(() => null);
  if (!b) return error('cuerpo inválido');
  const codigo = String(b.codigo ?? '').trim().toUpperCase();
  if (!codigo) return error('falta el código de acceso');
  const u = await env.DB.prepare('SELECT id, alias, genero, registrado_en FROM usuario WHERE codigo_acceso = ?')
    .bind(codigo).first<{ id: string; alias: string; genero: string; registrado_en: string | null }>();
  if (!u) return error('ese código de acceso no existe. Revisa la tarjeta que te entregaron.', 404, 'codigo_invalido');

  const genero = b.genero === 'M' || b.genero === 'F' ? b.genero : u.genero;
  const rango = ['18-24', '25-30', '31-40'].includes(b.rango_etario) ? b.rango_etario : null;
  const ciudad = typeof b.ciudad === 'string' ? b.ciudad.trim().slice(0, 60) : null;
  if (!b.consentimiento) return error('hay que aceptar el consentimiento para continuar', 400, 'consentimiento');
  if (!rango) return error('elige un rango de edad', 400, 'perfil_incompleto');

  await env.DB.prepare('UPDATE usuario SET genero = ?, rango_etario = ?, ciudad = ?, registrado_en = ? WHERE id = ?')
    .bind(genero, rango, ciudad, ahora(), u.id).run();

  const textoHash = typeof b.texto_hash === 'string' && b.texto_hash.length === 64
    ? b.texto_hash
    : await sha256(String(b.texto_consentimiento ?? 'v1'));
  const ip = request.headers.get('CF-Connecting-IP') ?? '';
  await env.DB.prepare(
    'INSERT INTO consentimiento (usuario_id, version, texto_hash, aceptado_en, ip_hash) VALUES (?,?,?,?,?)',
  ).bind(u.id, env.VERSION_CONSENTIMIENTO, textoHash, ahora(), ip ? await sha256(ip) : null).run();

  const firma = await hmac(env, u.id);
  return json({ id: u.id, alias: u.alias, genero, rango_etario: rango, ciudad }, 200,
    { 'Set-Cookie': ponerSesion(request, u.id, firma) });
};

const yo = async (request: Request, env: Env) => {
  const id = await usuarioDe(request, env);
  if (!id) return json({ registrado: false });
  const u = await env.DB.prepare('SELECT id, alias, genero, rango_etario, ciudad, registrado_en FROM usuario WHERE id = ?')
    .bind(id).first<any>();
  if (!u) return json({ registrado: false });
  return json({ registrado: !!u.registrado_en, perfil: u });
};

const armario = async (request: Request, env: Env, usuarioId: string) => {
  const ps = await leerArmario(env, usuarioId);
  return json({ prendas: ps, conteo: contarPorRanura(ps) });
};

const contarPorRanura = (ps: Prenda[]) => {
  const c = { superior: 0, inferior: 0, completo: 0, calzado: 0, abrigo: 0 } as Record<string, number>;
  for (const p of ps) c[p.categoria] = (c[p.categoria] ?? 0) + 1;
  return c;
};

const altaPrenda = async (request: Request, env: Env, usuarioId: string) => {
  const b = await request.json<any>().catch(() => null);
  if (!b || typeof b.imagen !== 'string') return error('falta la imagen');
  if (b.imagen.length > 700_000) return error('la imagen es demasiado grande: se envía comprimida a 200 KB', 413, 'imagen_grande');

  const t0 = Date.now();
  let deteccion;
  try {
    const r = await analizarPrenda(env, b.imagen, b.mime || 'image/jpeg');
    deteccion = r;
  } catch (e: any) {
    await evento(env, usuarioId, 'error_vision', { detalle: String(e.message).slice(0, 200), ms: Date.now() - t0 });
    if (String(e.message).includes('saturado') || String(e.message).includes('429')) {
      return error('el servicio está saturado, prueba en un minuto', 503, 'saturado');
    }
    return error('no se pudo analizar la foto, prueba de nuevo', 502, 'vision_fallo');
  }

  const v = validarDeteccion(deteccion.deteccion);
  if ('error' in v) {
    await evento(env, usuarioId, 'error_vision', { detalle: v.error, modelo: deteccion.uso.modelo });
    if (v.error === 'fuera_de_taxonomia') {
      return error('esto no entra en el armario: la app cataloga prendas de vestir y calzado, no gorras, bolsos, cinturones ni joyas', 422, 'fuera_de_taxonomia');
    }
    return error('en esta foto no se ve una prenda: encuadra solo la prenda y vuelve a intentar', 422, 'no_es_prenda');
  }

  const id = nuevoId('p');
  await env.DB.prepare(
    `INSERT INTO prenda (id, usuario_id, categoria, subcategoria, genero, color_primario, color_secundario, patron,
      formalidad, estacion, manga, largo, confianza, origen, corregida, miniatura, creada_en)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?, 'foto', 0, ?, ?)`,
  ).bind(id, usuarioId, v.categoria, v.subcategoria || 'camiseta', v.genero ?? 'unisex',
    v.color_primario, v.color_secundario, v.patron, v.formalidad, v.estacion, v.manga, v.largo,
    v.confianza, typeof b.miniatura === 'string' ? b.miniatura : null, ahora()).run();

  await evento(env, usuarioId, 'prenda_creada', {
    detalle: v.default_aplicado.length ? 'default_aplicado:' + v.default_aplicado.join(',') : null,
    ms: Date.now() - t0, modelo: deteccion.uso.modelo,
    tokens_in: deteccion.uso.tokens_in, tokens_out: deteccion.uso.tokens_out,
    acierto: v.incompleta ? 0 : 1,
  });
  await env.DB.prepare('DELETE FROM outfit_cache WHERE usuario_id = ?').bind(usuarioId).run();

  return json({ prenda: { id, ...v }, notas: v.notas, ms: Date.now() - t0 });
};


/**
 * REQ-01 — la detección no escribe.
 * POST /api/prenda/detectar analiza la foto y devuelve la propuesta con su id ya asignado,
 * pero no toca la tabla `prenda`: si el usuario cierra la pestaña, no queda residuo.
 */
const detectarPrenda = async (request: Request, env: Env, usuarioId: string) => {
  const b = await request.json<any>().catch(() => null);
  if (!b || typeof b.imagen !== 'string') return error('falta la imagen');
  if (b.imagen.length > 700_000) return error('la imagen es demasiado grande: se envía comprimida a 200 KB', 413, 'imagen_grande');

  const t0 = Date.now();
  let deteccion;
  try {
    deteccion = await analizarPrenda(env, b.imagen, b.mime || 'image/jpeg');
  } catch (e: any) {
    await evento(env, usuarioId, 'error_vision', { detalle: String(e.message).slice(0, 200), ms: Date.now() - t0 });
    if (String(e.message).includes('saturado') || String(e.message).includes('429')) {
      return error('el servicio está saturado, prueba en un minuto', 503, 'saturado');
    }
    return error('no se pudo analizar la foto, prueba de nuevo', 502, 'vision_fallo');
  }

  const v = validarDeteccion(deteccion.deteccion);
  if ('error' in v) {
    await evento(env, usuarioId, 'error_vision', { detalle: v.error, modelo: deteccion.uso.modelo });
    // REQ-06: el accesorio se rechaza con su propio mensaje, no «como camiseta».
    if (v.error === 'fuera_de_taxonomia') {
      return error('esto no entra en el armario: la app cataloga prendas de vestir y calzado, no gorras, bolsos, cinturones ni joyas', 422, 'fuera_de_taxonomia');
    }
    return error('en esta foto no se ve una prenda: encuadra solo la prenda y vuelve a intentar', 422, 'no_es_prenda');
  }

  const id = nuevoId('p');
  await evento(env, usuarioId, 'prenda_detectada', {
    detalle: id, ms: Date.now() - t0, modelo: deteccion.uso.modelo,
    tokens_in: deteccion.uso.tokens_in, tokens_out: deteccion.uso.tokens_out,
  });
  return json({ id, deteccion: v, ms: Date.now() - t0 });
};

/**
 * POST /api/prenda — guarda lo que el usuario confirmó.
 * La detección se revalida en el servidor: el navegador no manda criterio, solo valores.
 */
const guardarPrenda = async (request: Request, env: Env, usuarioId: string) => {
  const b = await request.json<any>().catch(() => null);
  if (!b || !b.deteccion || typeof b.deteccion !== 'object') return error('falta la detección confirmada');

  const id = typeof b.id === 'string' && /^p_[0-9a-zA-Z]{8}$/.test(b.id) ? b.id : nuevoId('p');
  const v = validarDeteccion(b.deteccion);
  if ('error' in v) return error('esa detección no se puede guardar', 422, v.error);

  const ya = await env.DB.prepare('SELECT id FROM prenda WHERE id = ?').bind(id).first();
  if (ya) return error('esa prenda ya está guardada', 409, 'duplicada');

  let mini: string | null = null;
  if (typeof b.miniatura === 'string' && PREFIJOS_MINI.some((p) => b.miniatura.startsWith(p)) && b.miniatura.length <= TOPE_MINI) {
    mini = b.miniatura;
  }

  await env.DB.prepare(
    `INSERT INTO prenda (id, usuario_id, categoria, subcategoria, genero, color_primario, color_secundario, patron,
      formalidad, estacion, manga, largo, confianza, origen, corregida, miniatura, creada_en)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?, 'foto', ?, ?, ?)`,
  ).bind(id, usuarioId, v.categoria, v.subcategoria || 'camiseta', v.genero ?? 'unisex',
    v.color_primario, v.color_secundario, v.patron, v.formalidad, v.estacion, v.manga, v.largo,
    v.confianza, Array.isArray(b.campos_editados) && b.campos_editados.length ? 1 : 0,
    mini, ahora()).run();

  const editados: string[] = Array.isArray(b.campos_editados) ? b.campos_editados.map(String).slice(0, 12) : [];
  const msCliente = Number(b.ms_cliente);
  await evento(env, usuarioId, 'prenda_creada', {
    detalle: id + (v.default_aplicado.length ? '|default_aplicado:' + v.default_aplicado.join(',') : ''),
    ms: Number.isFinite(msCliente) && msCliente > 0 ? Math.round(msCliente) : undefined,
    acierto: editados.length || v.incompleta ? 0 : 1,
  });
  // métrica 3 de la Tabla 9: qué prenda se corrigió (antes solo se guardaba qué campos)
  if (editados.length) {
    await evento(env, usuarioId, 'prenda_corregida', { detalle: `${id}|${editados.join(',')}`, acierto: 0 });
  }
  await env.DB.prepare('DELETE FROM outfit_cache WHERE usuario_id = ?').bind(usuarioId).run();

  return json({ prenda: { ...v, id, miniatura: mini } });
};

/** POST /api/prenda/conjunto/detectar — igual que el alta simple, pero devuelve la lista. */
const detectarConjunto = async (request: Request, env: Env, usuarioId: string) => {
  const b = await request.json<any>().catch(() => null);
  if (!b || typeof b.imagen !== 'string') return error('falta la imagen');
  if (b.imagen.length > 700_000) return error('la imagen es demasiado grande: se envía comprimida a 200 KB', 413, 'imagen_grande');

  const t0 = Date.now();
  let analisis;
  try {
    analisis = await analizarConjunto(env, b.imagen, b.mime || 'image/jpeg');
  } catch (e: any) {
    await evento(env, usuarioId, 'error_vision', { detalle: String(e.message).slice(0, 200), ms: Date.now() - t0 });
    if (String(e.message).includes('saturado') || String(e.message).includes('429')) {
      return error('el servicio está saturado, prueba en un minuto', 503, 'saturado');
    }
    return error('no se pudo analizar la foto, prueba de nuevo', 502, 'vision_fallo');
  }

  const prendas = analisis.prendas
    .map((d) => validarDeteccion(d))
    .filter((v) => !('error' in v))
    .slice(0, 5)
    .map((v) => ({ id: nuevoId('p'), ...(v as Exclude<typeof v, { error: string }>) }));

  if (!prendas.length) {
    await evento(env, usuarioId, 'error_vision', { detalle: 'conjunto_sin_prendas', modelo: analisis.uso.modelo });
    return error('en esta foto no se vio ninguna prenda. Encuadra el conjunto entero y prueba otra vez', 422, 'no_es_prenda');
  }

  await evento(env, usuarioId, 'prenda_detectada', {
    detalle: 'conjunto:' + prendas.length, ms: Date.now() - t0, modelo: analisis.uso.modelo,
    tokens_in: analisis.uso.tokens_in, tokens_out: analisis.uso.tokens_out,
  });
  return json({ prendas, ms: Date.now() - t0 });
};

/** POST /api/prenda/conjunto/guardar — inserta solo las prendas que el usuario dejó marcadas. */
const guardarConjunto = async (request: Request, env: Env, usuarioId: string) => {
  const b = await request.json<any>().catch(() => null);
  const lista = Array.isArray(b?.prendas) ? b.prendas.slice(0, 5) : [];
  if (!lista.length) return error('no hay prendas para guardar');

  const creadas: any[] = [];
  for (const item of lista) {
    if (!item || !item.deteccion) continue;
    const v = validarDeteccion(item.deteccion);
    if ('error' in v) continue;
    const id = typeof item.id === 'string' && /^p_[0-9a-zA-Z]{8}$/.test(item.id) ? item.id : nuevoId('p');
    const ya = await env.DB.prepare('SELECT id FROM prenda WHERE id = ?').bind(id).first();
    if (ya) continue;
    let mini: string | null = null;
    if (typeof item.miniatura === 'string' && PREFIJOS_MINI.some((p) => item.miniatura.startsWith(p)) && item.miniatura.length <= TOPE_MINI) {
      mini = item.miniatura;
    }
    await env.DB.prepare(
      `INSERT INTO prenda (id, usuario_id, categoria, subcategoria, genero, color_primario, color_secundario, patron,
        formalidad, estacion, manga, largo, confianza, origen, corregida, miniatura, creada_en)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?, 'conjunto', ?, ?, ?)`,
    ).bind(id, usuarioId, v.categoria, v.subcategoria || 'camiseta', v.genero ?? 'unisex',
      v.color_primario, v.color_secundario, v.patron, v.formalidad, v.estacion, v.manga, v.largo,
      v.confianza, Array.isArray(item.campos_editados) && item.campos_editados.length ? 1 : 0,
      mini, ahora()).run();
    creadas.push({ id, ...v, miniatura: mini });
  }

  if (!creadas.length) return error('ninguna de esas prendas se pudo guardar', 422);

  await evento(env, usuarioId, 'prenda_creada', {
    detalle: 'conjunto:' + creadas.length,
    ms: Number.isFinite(Number(b.ms_cliente)) && Number(b.ms_cliente) > 0 ? Math.round(Number(b.ms_cliente)) : undefined,
    acierto: 1,
  });
  await env.DB.prepare('DELETE FROM outfit_cache WHERE usuario_id = ?').bind(usuarioId).run();
  return json({ prendas: creadas, guardadas: creadas.length });
};

/**
 * Alta de conjunto: una foto de la persona con todo puesto → varias prendas.
 * El modelo propone la lista; las prendas se guardan ya (como en el alta simple) y la
 * pantalla de confirmación borra las que el usuario desmarque o corrige el resto.
 */
const altaConjunto = async (request: Request, env: Env, usuarioId: string) => {
  const b = await request.json<any>().catch(() => null);
  if (!b || typeof b.imagen !== 'string') return error('falta la imagen');
  if (b.imagen.length > 700_000) return error('la imagen es demasiado grande: se envía comprimida a 200 KB', 413, 'imagen_grande');

  const t0 = Date.now();
  let analisis;
  try {
    analisis = await analizarConjunto(env, b.imagen, b.mime || 'image/jpeg');
  } catch (e: any) {
    await evento(env, usuarioId, 'error_vision', { detalle: String(e.message).slice(0, 200), ms: Date.now() - t0 });
    if (String(e.message).includes('saturado') || String(e.message).includes('429')) {
      return error('el servicio está saturado, prueba en un minuto', 503, 'saturado');
    }
    return error('no se pudo analizar la foto, prueba de nuevo', 502, 'vision_fallo');
  }

  const validas = analisis.prendas
    .map((d) => validarDeteccion(d))
    .filter((v) => !('error' in v)) as PrendaValidada[];

  if (!validas.length) {
    await evento(env, usuarioId, 'error_vision', { detalle: 'conjunto_sin_prendas', modelo: analisis.uso.modelo });
    return error('en esta foto no se vio ninguna prenda. Encuadra el conjunto entero y prueba otra vez', 422, 'no_es_prenda');
  }

  const creadas: any[] = [];
  for (const v of validas.slice(0, 5)) {
    const id = nuevoId('p');
    await env.DB.prepare(
      `INSERT INTO prenda (id, usuario_id, categoria, subcategoria, genero, color_primario, color_secundario, patron,
        formalidad, estacion, manga, largo, confianza, origen, corregida, miniatura, creada_en)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?, 'conjunto', 0, NULL, ?)`,
    ).bind(id, usuarioId, v.categoria, v.subcategoria || 'camiseta', v.genero ?? 'unisex',
      v.color_primario, v.color_secundario, v.patron, v.formalidad, v.estacion, v.manga, v.largo,
      v.confianza, ahora()).run();
    creadas.push({ id, ...v });
  }

  await evento(env, usuarioId, 'prenda_creada', {
    detalle: 'conjunto:' + creadas.length,
    ms: Date.now() - t0, modelo: analisis.uso.modelo,
    tokens_in: analisis.uso.tokens_in, tokens_out: analisis.uso.tokens_out,
    acierto: 1,
  });
  await env.DB.prepare('DELETE FROM outfit_cache WHERE usuario_id = ?').bind(usuarioId).run();

  return json({ prendas: creadas, ms: Date.now() - t0 });
};

const corregirPrenda = async (request: Request, env: Env, usuarioId: string, id: string) => {
  const b = await request.json<any>().catch(() => null);
  if (!b) return error('cuerpo inválido');
  const p = await env.DB.prepare('SELECT * FROM prenda WHERE id = ? AND usuario_id = ?').bind(id, usuarioId).first<any>();
  if (!p) return error('esa prenda no existe en tu armario', 404);

  const campos: string[] = [];
  const valores: unknown[] = [];
  const set = (col: string, val: unknown) => { campos.push(`${col} = ?`); valores.push(val); };

  if (typeof b.subcategoria === 'string') {
    const cat = categoriaDe(b.subcategoria);
    if (!cat) return error('esa subcategoría no existe en la taxonomía');
    set('subcategoria', b.subcategoria);
    set('categoria', cat);
    if (b.formalidad === undefined) {
      const { DEFAULTS } = await import('./taxonomia');
      const d = DEFAULTS[b.subcategoria];
      if (d) { set('formalidad', d.formalidad); set('estacion', d.estacion); }
    }
  }
  if (b.genero === 'M' || b.genero === 'F' || b.genero === 'unisex') set('genero', b.genero);
  if (typeof b.color_primario === 'string' && (COLORES as readonly string[]).includes(b.color_primario)) set('color_primario', b.color_primario);
  if (b.color_secundario === null || (typeof b.color_secundario === 'string' && (COLORES as readonly string[]).includes(b.color_secundario))) set('color_secundario', b.color_secundario);
  if (typeof b.patron === 'string' && (PATRONES as readonly string[]).includes(b.patron as never)) set('patron', b.patron);
  if (Number.isInteger(b.formalidad) && b.formalidad >= 1 && b.formalidad <= 5) set('formalidad', b.formalidad);
  if (['verano', 'entretiempo', 'invierno', 'todo'].includes(b.estacion)) set('estacion', b.estacion);

  if (!campos.length) return error('no hay nada que corregir');
  set('corregida', 1);
  valores.push(id, usuarioId);
  await env.DB.prepare(`UPDATE prenda SET ${campos.join(', ')} WHERE id = ? AND usuario_id = ?`).bind(...valores).run();
  await evento(env, usuarioId, 'prenda_corregida', { detalle: Object.keys(b).join(',') , acierto: 0 });
  await env.DB.prepare('DELETE FROM outfit_cache WHERE usuario_id = ?').bind(usuarioId).run();

  const actual = await env.DB.prepare('SELECT * FROM prenda WHERE id = ?').bind(id).first<FilaPrenda>();
  return json({ prenda: actual ? aPrenda(actual) : null });
};

const borrarPrenda = async (env: Env, usuarioId: string, id: string) => {
  const r = await env.DB.prepare('DELETE FROM prenda WHERE id = ? AND usuario_id = ?').bind(id, usuarioId).run();
  await env.DB.prepare('DELETE FROM outfit_cache WHERE usuario_id = ?').bind(usuarioId).run();
  return json({ borradas: r.meta?.changes ?? 0 });
};

/**
 * Miniatura de una prenda que nació sin ella (alta de conjunto).
 * La foto del conjunto se descarta en el servidor, pero el navegador todavía la tiene en
 * memoria: recorta la caja que devolvió el modelo y la manda acá. No marca la prenda como
 * corregida ni toca su etiqueta — es la foto, no un cambio de dato del usuario.
 */
const PREFIJOS_MINI = ['data:image/jpeg;base64,', 'data:image/png;base64,'];
// hasta 200 KB: la miniatura con fondo transparente es un PNG y pesa más que el jpeg
const TOPE_MINI = 200_000;

const adjuntarMiniatura = async (request: Request, env: Env, usuarioId: string, id: string) => {
  const b = await request.json<any>().catch(() => null);
  const mini = typeof b?.miniatura === 'string' ? b.miniatura : '';
  if (!PREFIJOS_MINI.some((p) => mini.startsWith(p))) return error('la miniatura tiene que ser un JPEG o un PNG', 400, 'miniatura_invalida');
  if (mini.length > TOPE_MINI) return error('la miniatura es demasiado grande', 413, 'miniatura_grande');

  const p = await env.DB.prepare('SELECT id FROM prenda WHERE id = ? AND usuario_id = ?').bind(id, usuarioId).first();
  if (!p) return error('esa prenda no existe en tu armario', 404);

  await env.DB.prepare('UPDATE prenda SET miniatura = ? WHERE id = ? AND usuario_id = ?')
    .bind(mini, id, usuarioId).run();
  await evento(env, usuarioId, 'miniatura_adjunta', { detalle: id });
  return json({ ok: true, kb: Math.round((mini.length * 3) / 4 / 1024) });
};

/** Traduce el motivo del descarte a una frase que el usuario pueda accionar. */
const MOTIVO_TEXTO: Record<string, string> = {
  formalidad_entre_capas: 'la prenda de arriba y la de abajo tienen que tener una formalidad parecida (hasta 3 puntos de diferencia)',
  formalidad_calzado: 'el calzado tiene que tener una formalidad cercana al resto del conjunto (hasta 2,5 puntos)',
  mismo_color: 'la prenda de arriba y la de abajo quedan del mismo color y patrón, y el calzado no contrasta',
  estacion_opuesta: 'se están mezclando prendas de verano con prendas de invierno',
  dos_patrones: 'las prendas disponibles tienen dos o más patrones fuertes y no se pueden juntar',
  una_sola_prenda: 'un conjunto necesita al menos dos prendas (un vestido solo no alcanza)',
};

/** Nombre llano de la formalidad, para poder explicar por qué una prenda no entra en el filtro. */
const NOMBRE_FORMALIDAD: Record<number, string> = {
  1: 'deportiva', 2: 'informal', 3: 'casual', 4: 'casual elegante', 5: 'etiqueta',
};

const CATEGORIA_DE_FALTA: { prueba: RegExp; categoria: string }[] = [
  { prueba: /arriba/, categoria: 'superior' },
  { prueba: /abajo/, categoria: 'inferior' },
  { prueba: /calzado/, categoria: 'calzado' },
];

/**
 * «Falta una prenda de arriba» a secas engañaba al usuario cuando el armario SÍ tenía una:
 * el problema era su formalidad o su estación. Ahora el mensaje dice cuál es y por qué no entra.
 */
const explicarSinCombinaciones = (
  r: ResultadoMotor, armario: Prenda[], ocasion: Ocasion, clima: Clima,
): string => {
  const [lo, hi] = BANDA_FORMALIDAD[ocasion];
  const rango = lo === hi ? String(lo) : `${lo} a ${hi}`;
  if (r.faltan.length) {
    const partes = r.faltan.map((falta) => {
      const cat = CATEGORIA_DE_FALTA.find((c) => c.prueba.test(falta));
      const hay = cat ? armario.filter((p) => p.categoria === cat.categoria) : [];
      if (!hay.length) return falta;
      const descripcion = hay.map((p) => `${NOMBRE_FORMALIDAD[p.formalidad] ?? p.formalidad} (${p.formalidad})`).join(', ');
      // la categoría existe: o la formalidad no llega ni con la tolerancia máxima, o falla la estación
      const pasanFormalidad = hay.filter((p) => p.formalidad >= lo - 2 && p.formalidad <= hi + 2);
      if (!pasanFormalidad.length) {
        return `${falta}: la que tienes es de formalidad ${descripcion} y esta ocasión pide ${rango}`;
      }
      const estaciones = [...new Set(hay.map((p) => p.estacion))].join(', ');
      return `${falta}: la que tienes es de estación ${estaciones} y este clima pide ${ESTACION_DE_CLIMA[clima]}`;
    });
    return `Para armar un conjunto falta ${partes.join('; ')}.`;
  }
  const primero = r.motivos[0];
  if (!primero) return 'no hay combinaciones válidas con este armario y estos filtros. Sube alguna prenda más o cambia la ocasión.';
  const texto = MOTIVO_TEXTO[primero.regla] ?? 'las reglas de combinación no lo permiten';
  const cuenta = r.generadas === 1 ? '1 combinación posible' : `${r.generadas} combinaciones posibles`;
  return `No pude armar un conjunto porque ${texto}. Revisé ${cuenta} de tu armario y ${r.generadas === 1 ? 'no pasó' : 'ninguna pasó'}.`;
};

/**
 * REQ-09 — la coherencia de clima se verifica, no se confía.
 * Si la justificación nombra un clima que no es el elegido («hace frío» con clima cálido),
 * no se entrega: se reemplaza por la plantilla determinista, que siempre es coherente.
 */
const OTRO_CLIMA: Record<Clima, RegExp> = {
  calido: /(\bfr[íi]o\b|\bfr[íi]a\b|\babrigad|\babrigo\b|t[eé]rmic|invierno)/i,
  templado: /(invierno|verano|hace (mucho )?calor|hace fr[íi]o)/i,
  frio: /(\bcalor\b|c[áa]lid|\bverano\b)/i,
};
const climaCoherente = (justificacion: string, clima: Clima) => !OTRO_CLIMA[clima].test(justificacion);

/**
 * REQ-18 — «te falta» enriquecido, por reglas y sin modelo.
 * Dice qué prenda falta, en qué color y con qué formalidad, mirando lo que ya hay en el
 * armario: primero un neutro que no esté usado, después el color que menos aparece.
 */
const PIEZA_POR_FALTA: { busca: RegExp; pieza: string }[] = [
  { busca: /arriba|superior|camisa|blusa/i, pieza: 'una prenda de arriba' },
  { busca: /abajo|inferior|pantal/i, pieza: 'una prenda de abajo' },
  { busca: /calzado|zapato|zapatilla/i, pieza: 'calzado' },
  { busca: /abrigo|chaqueta|saco|blazer/i, pieza: 'un abrigo' },
];

const sugerirFalta = (faltan: string[], armario: Prenda[], ocasion: Ocasion, clima: Clima) => {
  const [lo, hi] = BANDA_FORMALIDAD[ocasion];
  const formalidad = Math.round((lo + hi) / 2);
  const usados = armario.map((p) => p.color_primario).filter((c): c is Color => !!c);
  const neutroLibre = NEUTROS.find((c) => !usados.includes(c));
  const color = neutroLibre ?? (usados.length ? usados[0] : 'negro');
  const estacion = ESTACION_DE_CLIMA[clima];

  return faltan.map((texto) => {
    const conocida = PIEZA_POR_FALTA.find((x) => x.busca.test(texto));
    const pieza = conocida?.pieza ?? texto;
    const motivo = neutroLibre
      ? 'un neutro que todavía no tienes y combina con todo lo demás'
      : `el color que menos se repite en tu armario (${color})`;
    return {
      pieza,
      color,
      formalidad,
      estacion,
      motivo,
      texto: `${pieza} en ${color} (${motivo}), formalidad ${formalidad} de 5.`,
    };
  });
};

const outfit = async (request: Request, env: Env, usuarioId: string) => {
  const b = await request.json<any>().catch(() => null);
  const ocasion = b?.ocasion as Ocasion;
  const clima = b?.clima as Clima;
  if (!['casual', 'laboral', 'formal'].includes(ocasion)) return error('elige una ocasión: casual, laboral o formal');
  if (!['calido', 'templado', 'frio'].includes(clima)) return error('elige un clima: cálido, templado o frío');

  const u = await env.DB.prepare('SELECT genero FROM usuario WHERE id = ?').bind(usuarioId).first<{ genero: 'M' | 'F' }>();
  if (!u) return error('sesión inválida', 401);

  const armario = await leerArmario(env, usuarioId);
  if (!armario.length) return json({ estado: 'armario_vacio', mensaje: 'todavía no hay prendas: sube al menos una superior y una inferior (o un vestido) y el calzado.' });

  const clave = await sha256(`${usuarioId}|${ocasion}|${clima}|${await hashArmario(armario)}`);
  // REQ-02: «Volver a generar» pasa forzar=true y salta la lectura de la caché; la escritura
  // sigue igual, así que la siguiente consulta normal vuelve a servirse de la caché.
  // `desde` es cuántas alternativas ya vio el navegador: con forzar se sirve la siguiente sin
  // repetir, que es lo que hacía falta para que el botón no fuera un simple recargar.
  const forzar = b?.forzar === true;
  const desde = Number.isFinite(Number(b?.desde)) ? Math.max(0, Math.trunc(Number(b.desde))) : 0;
  const cache = forzar ? null : await env.DB.prepare('SELECT * FROM outfit_cache WHERE clave = ? AND expira_en > ?')
    .bind(clave, ahora()).first<any>();
  if (cache) {
    const ids: string[] = JSON.parse(cache.prendas_json);
    const porId = new Map(armario.map((p) => [p.id, p]));
    // el motor se vuelve a correr solo para la trazabilidad: cuesta microsegundos y evita
    // que la respuesta cacheada salga sin "cuántas combinaciones se revisaron"
    const traza = recomendar(armario, ocasion, clima, u.genero);
    const diversas = diversificar(traza.combinaciones);
    const combinacion = diversas.find((c) => c.ids.length === ids.length && c.ids.every((id) => ids.includes(id)));
    const indice = Math.max(0, combinacion ? diversas.indexOf(combinacion) : 0);
    return json({
      origen: 'cache',
      ocasion, clima,
      prendas: ids.map((id) => porId.get(id)).filter(Boolean),
      justificacion: cache.justificacion,
      falta: combinacion && combinacion.ids.some((id) => porId.get(id)?.categoria === 'calzado') ? [] : ['calzado'],
      sugerencias: sugerirFalta(
        combinacion && combinacion.ids.some((id) => porId.get(id)?.categoria === 'calzado') ? [] : ['calzado'],
        armario, ocasion, clima),
      desglose: combinacion?.desglose ?? [],
      relajado: traza.relajado,
      generadas: traza.generadas,
      descartadas: traza.descartadas,
      alternativas: Math.max(0, diversas.length - 1),
      indice,
      total: diversas.length,
      restantes: Math.max(0, diversas.length - indice - 1),
    });
  }

  const r = recomendar(armario, ocasion, clima, u.genero);
  if (!r.combinaciones.length) {
    return json({
      estado: 'sin_combinaciones',
      mensaje: explicarSinCombinaciones(
        r,
        armario.filter((p) => p.genero === u.genero || p.genero === 'unisex'),
        ocasion, clima,
      ),
      relajado: r.relajado,
      motivos: r.motivos,
      faltan: r.faltan,
      sugerencias: sugerirFalta(r.faltan, armario, ocasion, clima),
      generadas: r.generadas,
      descartadas: r.descartadas,
    });
  }

  // REQ-02: la lista que se ofrece es la diversificada —ninguna prenda más de tres veces—, así
  // que «Otra opción» siempre cambia algo y el total que se cuenta es el real.
  const diversas = diversificar(r.combinaciones);
  const indice = forzar ? (desde < diversas.length ? desde : 0) : 0;
  const elegida = diversas[indice];

  const t0 = Date.now();
  // Con `forzar` la combinación la decide `desde` (la siguiente que el usuario no vio) y el
  // modelo solo redacta; sin `forzar`, el modelo elige entre las mejores, como hasta ahora.
  const candidatas = forzar ? [elegida] : diversas.slice(0, 6);
  let redaccion = await redactarOutfit(env, ocasion, clima, candidatas, armario);
  let origen = 'llm';
  // REQ-09: el texto del modelo se verifica contra el clima elegido antes de mostrarlo.
  if (redaccion.origen === 'llm' && !climaCoherente(redaccion.justificacion, clima)) {
    await evento(env, usuarioId, 'outfit_clima_incoherente', {
      detalle: redaccion.justificacion.slice(0, 200), modelo: redaccion.uso?.modelo,
    });
    redaccion = { ...redaccion, origen: 'plantilla', motivo_respaldo: 'clima_incoherente' };
  }
  if (redaccion.origen === 'plantilla') {
    origen = 'plantilla';
    const mejor = elegida;
    const porId = new Map(armario.map((p) => [p.id, p]));
    const falta = mejor.ids.some((id) => porId.get(id)?.categoria === 'calzado') ? [] : ['calzado'];
    redaccion = {
      elegido: mejor.ids,
      justificacion: justificarPorPlantilla(mejor, armario, ocasion, clima, falta),
      falta,
      origen: 'plantilla',
      uso: redaccion.uso,
    };
    await evento(env, usuarioId, 'outfit_respaldo', {
      detalle: redaccion.motivo_respaldo ?? 'sin_respuesta', modelo: redaccion.uso?.modelo,
      ms: Date.now() - t0,
    });
  }

  const porId = new Map(armario.map((p) => [p.id, p]));
  const elegidas = redaccion.elegido.map((id) => porId.get(id)).filter((p): p is Prenda => !!p);
  const desglose = r.combinaciones.find((c) => c.ids.length === redaccion.elegido.length && c.ids.every((id) => redaccion.elegido.includes(id)))?.desglose ?? [];

  const idOutfit = nuevoId('o');
  const puntaje = r.combinaciones.find((c) => c.ids.length === redaccion.elegido.length
    && c.ids.every((id) => redaccion.elegido.includes(id)))?.score ?? elegida.score;
  await env.DB.prepare(
    'INSERT INTO outfit (id, usuario_id, ocasion, clima, prendas_json, justificacion, score, origen, creado_en) VALUES (?,?,?,?,?,?,?,?,?)',
  ).bind(idOutfit, usuarioId, ocasion, clima, JSON.stringify(redaccion.elegido),
    redaccion.justificacion, puntaje, origen, ahora()).run();

  const expira = new Date(Date.now() + 86400_000).toISOString();
  await env.DB.prepare(
    'INSERT OR REPLACE INTO outfit_cache (clave, usuario_id, prendas_json, justificacion, score, origen, creado_en, expira_en) VALUES (?,?,?,?,?,?,?,?)',
  ).bind(clave, usuarioId, JSON.stringify(redaccion.elegido), redaccion.justificacion,
    puntaje, origen, ahora(), expira).run();

  await evento(env, usuarioId, 'outfit_generado', {
    ms: Date.now() - t0, modelo: redaccion.uso?.modelo,
    tokens_in: redaccion.uso?.tokens_in, tokens_out: redaccion.uso?.tokens_out,
    detalle: origen === 'plantilla' ? 'respaldo' : null,
  });

  return json({
    origen,
    ocasion, clima,
    prendas: elegidas,
    justificacion: redaccion.justificacion,
    falta: redaccion.falta,
    sugerencias: sugerirFalta(redaccion.falta ?? [], armario, ocasion, clima),
    desglose,
    relajado: r.relajado,
    alternativas: Math.max(0, diversas.length - 1),
    indice,
    total: diversas.length,
    restantes: Math.max(0, diversas.length - indice - 1),
    generadas: r.generadas,
    descartadas: r.descartadas,
  });
};

const alternativas = async (request: Request, env: Env, usuarioId: string) => {
  const url = new URL(request.url);
  const ocasion = url.searchParams.get('ocasion') as Ocasion;
  const clima = url.searchParams.get('clima') as Clima;
  const saltar = Number(url.searchParams.get('saltar') ?? 0);
  const u = await env.DB.prepare('SELECT genero FROM usuario WHERE id = ?').bind(usuarioId).first<{ genero: 'M' | 'F' }>();
  if (!u) return error('sesión inválida', 401);
  const armario = await leerArmario(env, usuarioId);
  const r = recomendar(armario, ocasion, clima, u.genero);
  if (!r.combinaciones.length) return json({ estado: 'sin_combinaciones', mensaje: r.aviso });
  // REQ-02: se recorre la MISMA lista diversificada que arma la recomendación, y al agotarla se
  // dice, en vez de repetir la última (que era lo que pasaba antes de este cambio).
  const diversas = diversificar(r.combinaciones);
  if (saltar >= diversas.length) {
    return json({
      estado: 'sin_alternativas',
      mensaje: 'Se terminaron las combinaciones de este armario para esa ocasión y ese clima. Puedes volver a generar o cargar más prendas.',
      total: diversas.length,
      restantes: 0,
    });
  }
  const i = Math.max(0, saltar);
  const c = diversas[i];
  const porId = new Map(armario.map((p) => [p.id, p]));
  const falta = c.ids.some((id) => porId.get(id)?.categoria === 'calzado') ? [] : ['calzado'];
  return json({
    origen: 'motor',
    prendas: c.ids.map((id) => porId.get(id)).filter(Boolean),
    justificacion: justificarPorPlantilla(c, armario, ocasion, clima, falta),
    falta, desglose: c.desglose,
    indice: i,
    total: diversas.length,
    restantes: Math.max(0, diversas.length - i - 1),
  });
};

/**
 * REQ-11 — Mi Cuenta: lo que la app sabe del usuario y el borrado total.
 * El borrado arrastra prendas, outfits, telemetría, consentimiento y la cuenta misma:
 * la LOPDP pide que el dato deje de existir, no que se marque como borrado.
 */
const cuenta = async (request: Request, env: Env, usuarioId: string) => {
  const u = await env.DB.prepare(
    'SELECT alias, genero, rango_etario, ciudad, creado_en, registrado_en FROM usuario WHERE id = ?',
  ).bind(usuarioId).first<any>();
  if (!u) return error('sesión inválida', 401);
  const c = await env.DB.prepare(
    'SELECT version, aceptado_en FROM consentimiento WHERE usuario_id = ? ORDER BY aceptado_en DESC',
  ).bind(usuarioId).first<any>();
  const n = await env.DB.prepare(
    `SELECT (SELECT COUNT(*) FROM prenda WHERE usuario_id = ?) AS prendas,
            (SELECT COUNT(*) FROM outfit WHERE usuario_id = ?) AS outfits,
            (SELECT COUNT(*) FROM evento WHERE usuario_id = ?) AS eventos`,
  ).bind(usuarioId, usuarioId, usuarioId).first<any>();
  return json({ perfil: u, consentimiento: c, prendas: n?.prendas ?? 0, outfits: n?.outfits ?? 0, eventos: n?.eventos ?? 0 });
};

const borrarCuenta = async (request: Request, env: Env, usuarioId: string) => {
  const b = await request.json<any>().catch(() => null);
  if (String(b?.confirmar ?? '').trim().toUpperCase() !== 'BORRAR') {
    return error('para borrar la cuenta hay que escribir BORRAR', 400, 'confirmacion');
  }
  const tablas = ['evento', 'outfit_cache', 'outfit', 'prenda', 'peticion', 'consentimiento'];
  const borrado: Record<string, number> = {};
  for (const t of tablas) {
    const r = await env.DB.prepare(`DELETE FROM ${t} WHERE usuario_id = ?`).bind(usuarioId).run();
    borrado[t] = r.meta?.changes ?? 0;
  }
  const u = await env.DB.prepare('DELETE FROM usuario WHERE id = ?').bind(usuarioId).run();
  borrado.usuario = u.meta?.changes ?? 0;
  return json({ borrada: true, borrado }, 200,
    { 'Set-Cookie': 'mk_sid=; Max-Age=0; Path=/; HttpOnly; SameSite=Lax' });
};

const salud = async (env: Env) => {
  const r = await env.DB.prepare('SELECT COUNT(*) AS n FROM usuario').first<{ n: number }>();
  return json({ ok: true, hora: ahora(), usuarios: r?.n ?? 0, modelos: { vision: env.MODELO_VISION, texto: env.MODELO_TEXTO } });
};

// ---------- router ----------

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(request);

    const ruta = url.pathname.replace(/\/+$/, '');
    const metodo = request.method;

    try {
      if (ruta === '/api/salud') return await salud(env);
      if (ruta === '/api/registro' && metodo === 'POST') return await registro(request, env);
      if (ruta === '/api/yo' && metodo === 'GET') return await yo(request, env);

      const usuarioId = await usuarioDe(request, env);
      if (!usuarioId) return error('entra con tu código de acceso', 401, 'sin_sesion');

      const perfil = await env.DB.prepare('SELECT registrado_en FROM usuario WHERE id = ?').bind(usuarioId)
        .first<{ registrado_en: string | null }>();
      // sin fila no hay usuario: la cuenta se borró y la cookie vieja ya no vale nada
      if (!perfil) return error('entra con tu código de acceso', 401, 'sin_sesion');
      if (!perfil.registrado_en) return error('completa tu perfil antes de seguir', 403, 'perfil_incompleto');

      const limite = await limitar(env, usuarioId, ruta);
      if (limite) return limite;

      if (ruta === '/api/armario' && metodo === 'GET') return await armario(request, env, usuarioId);
      if (ruta === '/api/prenda/detectar' && metodo === 'POST') return await detectarPrenda(request, env, usuarioId);
      // POST /api/prenda: con foto es el alta de una llamada (bancos de prueba); con la
      // detección confirmada es el guardado del flujo en dos pasos (REQ-01).
      if (ruta === '/api/prenda' && metodo === 'POST') {
        const cuerpo = await request.clone().json<any>().catch(() => null);
        if (cuerpo && typeof cuerpo.imagen === 'string') return await altaPrenda(request, env, usuarioId);
        return await guardarPrenda(request, env, usuarioId);
      }
      if (ruta === '/api/prenda/conjunto/detectar' && metodo === 'POST') return await detectarConjunto(request, env, usuarioId);
      if (ruta === '/api/prenda/conjunto/guardar' && metodo === 'POST') return await guardarConjunto(request, env, usuarioId);
      if (ruta === '/api/prenda/conjunto' && metodo === 'POST') {
        const cuerpo = await request.clone().json<any>().catch(() => null);
        if (cuerpo && Array.isArray(cuerpo.prendas) && !cuerpo.imagen) return await guardarConjunto(request, env, usuarioId);
        return await altaConjunto(request, env, usuarioId);
      }
      // tiene que ir antes de la ruta con :id o la tapa
      if (ruta.startsWith('/api/prenda/') && ruta.endsWith('/miniatura') && metodo === 'POST') {
        const id = ruta.slice('/api/prenda/'.length, -'/miniatura'.length);
        return await adjuntarMiniatura(request, env, usuarioId, id);
      }
      if (ruta.startsWith('/api/prenda/')) {
        const id = ruta.slice('/api/prenda/'.length);
        if (metodo === 'PATCH') return await corregirPrenda(request, env, usuarioId, id);
        if (metodo === 'DELETE') return await borrarPrenda(env, usuarioId, id);
      }
      if (ruta === '/api/cuenta' && metodo === 'GET') return await cuenta(request, env, usuarioId);
      if (ruta === '/api/cuenta' && metodo === 'DELETE') return await borrarCuenta(request, env, usuarioId);
      if (ruta === '/api/outfit' && metodo === 'POST') return await outfit(request, env, usuarioId);
      if (ruta === '/api/outfit/otra' && metodo === 'GET') return await alternativas(request, env, usuarioId);
      if (ruta === '/api/codigo' && metodo === 'POST') {
        // comodidad de administración: genera un código nuevo (solo con la clave de administración)
        const b = await request.json<any>().catch(() => ({}));
        if (b?.clave_admin !== env.SECRET) return error('no autorizado', 403);
        const codigo = generarCodigo();
        const id = nuevoId('u');
        await env.DB.prepare('INSERT INTO usuario (id, alias, genero, codigo_acceso, creado_en) VALUES (?,?,?,?,?)')
          .bind(id, b?.alias ?? 'validador', b?.genero === 'F' ? 'F' : 'M', codigo, ahora()).run();
        return json({ id, codigo });
      }

      return error('ruta no encontrada', 404);
    } catch (e: any) {
      console.error('fallo', ruta, e?.message ?? e);
      return error('falló el servidor de la app; prueba de nuevo en unos segundos', 500, 'interno');
    }
  },
};
