// Llamadas a Gemini: visión y texto. El Worker no decodifica la imagen (DESPLIEGUE §3.1).

import prompts from './prompts.json';
import { Combinacion } from './motor';
import { Deteccion, Prenda } from './taxonomia';

const BASE = 'https://generativelanguage.googleapis.com/v1beta/models';

interface Env {
  GEMINI_API_KEY: string;
  MODELO_VISION: string;
  MODELO_TEXTO: string;
  RESOLUCION_VISION: string;
}

export interface Uso { tokens_in: number; tokens_out: number; modelo: string }

const dormir = (ms: number) => new Promise((r) => setTimeout(r, ms));

const llamar = async (env: Env, modelo: string, cuerpo: unknown): Promise<any> => {
  const url = `${BASE}/${modelo}:generateContent?key=${env.GEMINI_API_KEY}`;
  let ultimo: string = '';
  for (let intento = 0; intento < 3; intento++) {
    const r = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(cuerpo),
    });
    if (r.ok) return r.json();
    ultimo = `${r.status}`;
    if (r.status === 429) { await dormir(1000 * 2 ** intento); continue; }
    if (r.status >= 500) { await dormir(500); continue; }
    const texto = await r.text();
    throw new Error(`gemini_${r.status}: ${texto.slice(0, 300)}`);
  }
  throw new Error(`gemini_saturado (${ultimo})`);
};

const textoDe = (resp: any): string => resp?.candidates?.[0]?.content?.parts?.[0]?.text ?? '';
const usoDe = (resp: any, modelo: string): Uso => ({
  tokens_in: resp?.usageMetadata?.promptTokenCount ?? 0,
  tokens_out: resp?.usageMetadata?.candidatesTokenCount ?? 0,
  modelo,
});

export const analizarPrenda = async (
  env: Env, imagen_b64: string, mime: string,
): Promise<{ deteccion: Deteccion; uso: Uso }> => {
  const modelo = env.MODELO_VISION;
  const resp = await llamar(env, modelo, {
    contents: [{ role: 'user', parts: [
      { text: (prompts as any).vision },
      { inlineData: { mimeType: mime || 'image/jpeg', data: imagen_b64 } },
    ] }],
    generationConfig: {
      temperature: 0.2,
      responseMimeType: 'application/json',
      responseSchema: (prompts as any).visionSchema,
      mediaResolution: `MEDIA_RESOLUTION_${(env.RESOLUCION_VISION || 'high').toUpperCase()}`,
      thinkingConfig: { thinkingBudget: 0 },
    },
  });
  const crudo = textoDe(resp).trim();
  try {
    return { deteccion: JSON.parse(crudo) as Deteccion, uso: usoDe(resp, modelo) };
  } catch {
    // un reintento con temperatura 0 antes de declarar fallo (§3)
    const resp2 = await llamar(env, modelo, {
      contents: [{ role: 'user', parts: [
        { text: (prompts as any).vision },
        { inlineData: { mimeType: mime || 'image/jpeg', data: imagen_b64 } },
      ] }],
      generationConfig: {
        temperature: 0,
        responseMimeType: 'application/json',
        responseSchema: (prompts as any).visionSchema,
        thinkingConfig: { thinkingBudget: 0 },
      },
    });
    const crudo2 = textoDe(resp2).trim();
    try {
      return { deteccion: JSON.parse(crudo2) as Deteccion, uso: usoDe(resp2, modelo) };
    } catch {
      throw new Error('json_invalido');
    }
  }
};

/**
 * Variante de lista: devuelve TODAS las prendas visibles de un conjunto en una sola llamada.
 * Medido sobre 27 fotos de persona: 2,70 prendas por foto y 1 sola inventada de 73
 * (03-tecnico/bench/muestra-maik-2026-11-21/RESULTADO-PERSONAS.md).
 */
export const analizarConjunto = async (
  env: Env, imagen_b64: string, mime: string,
): Promise<{ prendas: Deteccion[]; uso: Uso }> => {
  const modelo = env.MODELO_VISION;
  const resp = await llamar(env, modelo, {
    contents: [{ role: 'user', parts: [
      { text: (prompts as any).visionOutfit },
      { inlineData: { mimeType: mime || 'image/jpeg', data: imagen_b64 } },
    ] }],
    generationConfig: {
      temperature: 0.2,
      responseMimeType: 'application/json',
      responseSchema: (prompts as any).visionOutfitSchema,
      mediaResolution: `MEDIA_RESOLUTION_${(env.RESOLUCION_VISION || 'high').toUpperCase()}`,
      thinkingConfig: { thinkingBudget: 0 },
    },
  });
  const crudo = textoDe(resp).trim();
  let datos: { prendas?: Deteccion[] };
  try {
    datos = JSON.parse(crudo);
  } catch {
    throw new Error('json_invalido');
  }
  const prendas = Array.isArray(datos.prendas) ? datos.prendas.slice(0, 6) : [];
  return { prendas, uso: usoDe(resp, modelo) };
};

export interface RespuestaTexto {
  elegido: string[];
  justificacion: string;
  falta: string[];
  origen: 'llm' | 'plantilla';
  uso?: Uso;
  motivo_respaldo?: string;
}

const describe = (p: Prenda) =>
  `${p.id} = ${p.subcategoria} ${p.color_primario ?? 'sin color'}${p.color_secundario ? '/' + p.color_secundario : ''}, `
  + `${p.patron}, formalidad ${p.formalidad}, ${p.estacion}`;

export const redactarOutfit = async (
  env: Env,
  ocasion: string,
  clima: string,
  combinaciones: Combinacion[],
  armario: Prenda[],
): Promise<RespuestaTexto> => {
  const porId = new Map(armario.map((p) => [p.id, p]));
  const lista = combinaciones.map((c, i) =>
    `${i + 1}. [${c.ids.join(', ')}] puntaje ${c.score} — ${c.ids.map((id) => {
      const p = porId.get(id);
      return p ? describe(p) : id;
    }).join(' | ')}`,
  ).join('\n');

  const entrada = `Ocasión: ${ocasion}\nClima: ${clima}\n\nCombinaciones válidas:\n${lista}`;
  const modelo = env.MODELO_TEXTO;
  const resp = await llamar(env, modelo, {
    contents: [{ role: 'user', parts: [{ text: (prompts as any).texto }, { text: entrada }] }],
    generationConfig: {
      temperature: 0.6,
      responseMimeType: 'application/json',
      responseSchema: (prompts as any).textoSchema,
      thinkingConfig: { thinkingBudget: 0 },
    },
  });
  const uso = usoDe(resp, modelo);
  let json: any;
  try {
    json = JSON.parse(textoDe(resp).trim());
  } catch {
    return { elegido: [], justificacion: '', falta: [], origen: 'plantilla', uso, motivo_respaldo: 'json_invalido' };
  }

  const elegido: string[] = Array.isArray(json.elegido) ? json.elegido.map(String) : [];
  const valida = combinaciones.find(
    (c) => c.ids.length === elegido.length && c.ids.every((id) => elegido.includes(id)),
  );
  if (!valida) {
    return { elegido: [], justificacion: '', falta: [], origen: 'plantilla', uso, motivo_respaldo: 'prendas_fuera_del_conjunto' };
  }

  let justificacion = String(json.justificacion ?? '').trim();
  const frases = justificacion.split(/(?<=\.)\s+/).filter(Boolean);
  if (frases.length > 3) justificacion = frases.slice(0, 3).join(' ');

  const falta = Array.isArray(json.falta) ? json.falta.map(String).slice(0, 3) : [];
  return { elegido: valida.ids, justificacion, falta, origen: 'llm', uso };
};
