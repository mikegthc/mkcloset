// REQ-08 — quitar el fondo de la prenda, en el navegador y con el modelo en nuestro dominio.
// u2netp (4,5 MB) + onnxruntime-web se sirven desde /modelos y /vendor/ort; la primera vez se
// descargan y quedan en la caché del navegador. No hay llamadas a servicios de terceros.
//
// El proceso, en orden, y por qué cada paso:
//
//   1. ENCAJE SIN DEFORMAR. La foto entra en el cuadrado de 320 px del modelo conservando su
//      proporción, y el relleno se pinta con el color del marco de la propia foto. Antes se
//      estiraba a 320×320: deformar la silueta (un jean 232×341 entra aplastado) le quita al
//      modelo la forma que reconoce.
//
//   2. UNA PASADA POR FOTO, NO POR PRENDA. El modelo ve la escena completa, con pared
//      alrededor. Cuando se le daba el recorte al ras (6 % de margen), la prenda tocaba los
//      cuatro bordes y el modelo no tenía de dónde sacar el contorno: devolvía un bloque del
//      tamaño del marco. Ese fue el «recuadro beige» que se vio en el teléfono. Además, con
//      una sola pasada, un conjunto de cuatro prendas cuesta una inferencia y no cuatro.
//
//   3. CALIBRACIÓN ABSOLUTA. La salida de u2net es una sigmoide entre 0 y 1. Antes se estiraba
//      con (v − mín) / (máx − mín), y con eso el píxel más alto de una máscara mala —ruido— se
//      volvía opacidad plena: de ahí los fondos grises semitransparentes en toda la tarjeta.
//      Ahora se usa una rampa fija alrededor de 0,5 y lo que no llega no se inventa.
//
//   4. LIMPIEZA. Se queda la componente más grande (y las que pesan ≥ 30 % de ella), se
//      rellenan los huecos interiores (ojales, bolsillos, el hueco entre las piernas del jean)
//      y se suaviza el borde. Sin esto quedaban islas de piso sueltas en la miniatura.
//
//   5. DIAGNÓSTICO HONESTO. Si la máscara no es creíble (casi nada, casi todo) se devuelve
//      `ok: false` y la app guarda el recorte sin transparencia, con un aviso. Es preferible
//      una foto a un recorte que se come la pared: cuando la prenda y el fondo tienen el mismo
//      color, u2netp no inventa un contorno que no ve.
//
// El recorte (caja del modelo de visión → 3:4 → alfa) vive en `foto.js`, porque es geometría.

const MODELO = '/modelos/u2netp.onnx';
const LADO = 320;      // entrada del modelo
const MEDIA = [0.485, 0.456, 0.406];
const DESVIO = [0.229, 0.224, 0.225];

// Rampa del alfa: por debajo de 0,35 es fondo; por encima de 0,75 es prenda; en medio, borde.
const ALFA_BAJO = 0.35;
const ALFA_ALTO = 0.75;

// Credibilidad de la máscara: fracción de la foto que quedó opaca.
const COBERTURA_MINIMA = 0.015;
const COBERTURA_MAXIMA = 0.94;

/**
 * Credibilidad del contorno: gradiente medio DEBAJO del contorno dividido por el gradiente medio
 * de la foto. Si el contorno de la máscara no cae sobre un filo real (porque el modelo inventó
 * una silueta sobre una pared lisa), la razón baja. Medido en el lote: chaqueta beige sobre muro
 * blanco 3,4 contra 7,0 de un jean sobre baldosa. El corte en 4,5 es el punto medio.
 */
const FILO_MINIMO = 4.5;

let ort = null;
let sesion = null;
const memorias = new WeakMap();   // lienzo -> promesa de segmentación

const cargarOrt = async () => {
  if (ort) return ort;
  ort = await import('./vendor/ort/ort.wasm.min.mjs');
  ort.env.wasm.wasmPaths = '/vendor/ort/';
  ort.env.wasm.numThreads = 1;   // sin cabeceras de aislamiento no hay hilos
  ort.env.logLevel = 'error';
  return ort;
};

const abrirSesion = async () => {
  if (sesion) return sesion;
  const o = await cargarOrt();
  const r = await fetch(MODELO);
  if (!r.ok) throw new Error('modelo_no_disponible');
  const bytes = await r.arrayBuffer();
  sesion = await o.InferenceSession.create(bytes, {
    executionProviders: ['wasm'],
    graphOptimizationLevel: 'all',
  });
  return sesion;
};

/** Paso 1: la foto encajada en el cuadrado del modelo, sin deformar.
 *
 * El relleno de las bandas es la misma foto estirada al cuadrado y muy desenfocada: continúa el
 * color y la luz sin dejar una banda lisa con borde recto (que el modelo leía como objeto) y sin
 * repetir la prenda del otro lado, que es lo que pasaba con el relleno por espejo: en la chaqueta
 * beige el espejo duplicaba las mangas en los bordes y el modelo devolvía una mancha torcida.
 */
const prepararEntrada = (lienzo) => {
  const { width: w, height: h } = lienzo;
  const escala = Math.min(LADO / w, LADO / h);
  const dw = Math.max(1, Math.round(w * escala));
  const dh = Math.max(1, Math.round(h * escala));
  const dx = Math.round((LADO - dw) / 2);
  const dy = Math.round((LADO - dh) / 2);

  const c = document.createElement('canvas');
  c.width = LADO; c.height = LADO;
  const x = c.getContext('2d', { willReadFrequently: true });
  x.imageSmoothingQuality = 'high';
  x.save();
  x.filter = 'blur(16px)';
  x.drawImage(lienzo, -24, -24, LADO + 48, LADO + 48);   // de fondo, cubriendo todo el cuadro
  x.restore();
  x.drawImage(lienzo, dx, dy, dw, dh);
  return { lienzo: c, caja: { dx, dy, dw, dh } };
};

/** Paso 4a: componentes conexas. Devuelve la etiqueta de cada píxel opaco (-1 = fondo). */
const etiquetar = (op, lado) => {
  const n = op.length;
  const etiqueta = new Int32Array(n).fill(-1);
  const areas = [];
  const pila = new Int32Array(n);
  for (let inicio = 0; inicio < n; inicio++) {
    if (!op[inicio] || etiqueta[inicio] >= 0) continue;
    const id = areas.length;
    let area = 0;
    let tope = 0;
    pila[tope++] = inicio;
    etiqueta[inicio] = id;
    while (tope) {
      const p = pila[--tope];
      area++;
      const y = (p / lado) | 0;
      const x = p - y * lado;
      if (x > 0 && op[p - 1] && etiqueta[p - 1] < 0) { etiqueta[p - 1] = id; pila[tope++] = p - 1; }
      if (x < lado - 1 && op[p + 1] && etiqueta[p + 1] < 0) { etiqueta[p + 1] = id; pila[tope++] = p + 1; }
      if (y > 0 && op[p - lado] && etiqueta[p - lado] < 0) { etiqueta[p - lado] = id; pila[tope++] = p - lado; }
      if (y < lado - 1 && op[p + lado] && etiqueta[p + lado] < 0) { etiqueta[p + lado] = id; pila[tope++] = p + lado; }
    }
    areas.push(area);
  }
  return { etiqueta, areas };
};

/** Paso 4: se queda la prenda, se tiran las islas sueltas y se rellenan los huecos. */
const limpiar = (valores, lado) => {
  const n = lado * lado;
  const op = new Uint8Array(n);
  for (let i = 0; i < n; i++) op[i] = valores[i] > 0.5 ? 1 : 0;

  const { etiqueta, areas } = etiquetar(op, lado);
  if (!areas.length) return { alfa: new Uint8Array(n), trozos: 0, areas: [] };

  let mayor = 0;
  for (const a of areas) if (a > mayor) mayor = a;
  // Islas: se cae lo que no llega al 10 % de la pieza mayor. Un 30 % se comía mangas
  // separadas de la manga por una sombra (visto en la chaqueta beige: la manga derecha
  // quedó fuera del recorte).
  const corte = Math.max(0.003 * n, 0.1 * mayor);
  const aceptadas = new Set();
  areas.forEach((a, id) => {
    if (a >= corte) aceptadas.add(id);
  });

  const prenda = new Uint8Array(n);
  for (let i = 0; i < n; i++) prenda[i] = etiqueta[i] >= 0 && aceptadas.has(etiqueta[i]) ? 1 : 0;

  // Huecos: lo que no es prenda y no se alcanza desde el marco exterior.
  const fuera = new Uint8Array(n);
  const pila = new Int32Array(n);
  let tope = 0;
  const sembrar = (i) => { if (!prenda[i] && !fuera[i]) { fuera[i] = 1; pila[tope++] = i; } };
  for (let x = 0; x < lado; x++) { sembrar(x); sembrar((lado - 1) * lado + x); }
  for (let y = 0; y < lado; y++) { sembrar(y * lado); sembrar(y * lado + lado - 1); }
  while (tope) {
    const p = pila[--tope];
    const y = (p / lado) | 0;
    const x = p - y * lado;
    if (x > 0 && !prenda[p - 1] && !fuera[p - 1]) { fuera[p - 1] = 1; pila[tope++] = p - 1; }
    if (x < lado - 1 && !prenda[p + 1] && !fuera[p + 1]) { fuera[p + 1] = 1; pila[tope++] = p + 1; }
    if (y > 0 && !prenda[p - lado] && !fuera[p - lado]) { fuera[p - lado] = 1; pila[tope++] = p - lado; }
    if (y < lado - 1 && !prenda[p + lado] && !fuera[p + lado]) { fuera[p + lado] = 1; pila[tope++] = p + lado; }
  }

  const alfa = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    if (prenda[i] || !fuera[i]) alfa[i] = 255;
  }
  const resumen = areas.slice().sort((a, b) => b - a).slice(0, 8);
  return { alfa, trozos: aceptadas.size, areas: resumen };
};

/**
 * Credibilidad del contorno (paso 5): ¿la máscara se apoya en un filo real de la foto?
 * Se compara el gradiente medio de los píxeles del contorno contra el gradiente medio de la
 * imagen. Devuelve la razón; 1 significa «el contorno no se distingue del resto de la foto».
 */
const fuerzaDelContorno = (alfa, rgba, lado) => {
  const n = lado * lado;
  const gris = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    gris[i] = 0.299 * rgba[i * 4] + 0.587 * rgba[i * 4 + 1] + 0.114 * rgba[i * 4 + 2];
  }
  // suavizado 3×3: el gradiente tiene que medir estructura, no el ruido del JPEG
  const suave = new Float32Array(n);
  for (let y = 0; y < lado; y++) {
    for (let x = 0; x < lado; x++) {
      let s = 0, c = 0;
      for (let dy = -1; dy <= 1; dy++) {
        const yy = y + dy;
        if (yy < 0 || yy >= lado) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx;
          if (xx < 0 || xx >= lado) continue;
          s += gris[yy * lado + xx]; c++;
        }
      }
      suave[y * lado + x] = s / c;
    }
  }
  let sumaGlobal = 0, nGlobal = 0, sumaBorde = 0, nBorde = 0;
  for (let y = 1; y < lado - 1; y++) {
    for (let x = 1; x < lado - 1; x++) {
      const i = y * lado + x;
      const gx = -suave[i - lado - 1] - 2 * suave[i - 1] - suave[i + lado - 1]
        + suave[i - lado + 1] + 2 * suave[i + 1] + suave[i + lado + 1];
      const gy = -suave[i - lado - 1] - 2 * suave[i - lado] - suave[i - lado + 1]
        + suave[i + lado - 1] + 2 * suave[i + lado] + suave[i + lado + 1];
      const g = Math.sqrt(gx * gx + gy * gy);
      sumaGlobal += g; nGlobal++;
      if (alfa[i]) {
        const enElBorde = !alfa[i - 1] || !alfa[i + 1] || !alfa[i - lado] || !alfa[i + lado];
        if (enElBorde) { sumaBorde += g; nBorde++; }
      }
    }
  }
  if (!nBorde || !nGlobal) return 0;
  return (sumaBorde / nBorde) / ((sumaGlobal / nGlobal) || 1);
};

/**
 * Segmenta la FOTO COMPLETA y devuelve el alfa al tamaño del lienzo.
 * Se memoriza por lienzo: la misma foto se segmenta una sola vez aunque se guarden
 * varias prendas de ella.
 *
 * Devuelve { alfa: canvas | null, ok, cobertura, trozos, motivo }.
 */
export const segmentar = (lienzo) => {
  const guardada = memorias.get(lienzo);
  if (guardada) return guardada;
  const promesa = segmentarDeVerdad(lienzo).catch(() => ({
    alfa: null, ok: false, cobertura: 0, trozos: 0, motivo: 'modelo_no_disponible',
  }));
  memorias.set(lienzo, promesa);
  return promesa;
};

const segmentarDeVerdad = async (lienzo) => {
  const o = await cargarOrt();
  const s = await abrirSesion();
  const { lienzo: entrada, caja } = prepararEntrada(lienzo);

  // 1. tensor de entrada (NCHW, normalizado como pidió el modelo)
  const px = entrada.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, LADO, LADO).data;
  const n = LADO * LADO;
  const datos = new Float32Array(3 * n);
  for (let i = 0; i < n; i++) {
    datos[i] = (px[i * 4] / 255 - MEDIA[0]) / DESVIO[0];
    datos[n + i] = (px[i * 4 + 1] / 255 - MEDIA[1]) / DESVIO[1];
    datos[2 * n + i] = (px[i * 4 + 2] / 255 - MEDIA[2]) / DESVIO[2];
  }

  // 2. inferencia (la salida buena de u2net es la primera: la fusión de las seis laterales)
  const salida = await s.run({ [s.inputNames[0]]: new o.Tensor('float32', datos, [1, 3, LADO, LADO]) });
  const mascara = salida[s.outputNames[0]];
  if (!mascara?.data) throw new Error('sin_mascara');

  // 3. calibración absoluta, sin estirar mín/máx
  const crudo = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    crudo[i] = Math.min(1, Math.max(0, (mascara.data[i] - ALFA_BAJO) / (ALFA_ALTO - ALFA_BAJO)));
  }

  // 4. limpieza
  const { alfa, trozos, areas } = limpiar(crudo, LADO);

  // 5. ¿el contorno se apoya en un filo real?
  const filo = Number(fuerzaDelContorno(alfa, px, LADO).toFixed(2));

  // la cobertura se mide dentro del marco real de la foto: el relleno del encaje no cuenta
  let dentro = 0, opacos = 0;
  for (let y = caja.dy; y < caja.dy + caja.dh; y++) {
    for (let x = caja.dx; x < caja.dx + caja.dw; x++) {
      dentro++;
      if (alfa[y * LADO + x]) opacos++;
    }
  }
  const real = dentro ? opacos / dentro : 0;

  let motivo = null;
  if (real < COBERTURA_MINIMA) motivo = 'mascara_vacia';
  else if (real > COBERTURA_MAXIMA) motivo = 'mascara_completa';
  else if (filo < FILO_MINIMO) motivo = 'contorno_dudoso';

  // la máscara a 320 se arma igual, haya o no motivo de rechazo: el banco y la depuración la usan
  const mc = document.createElement('canvas');
  mc.width = LADO; mc.height = LADO;
  const mctx = mc.getContext('2d');
  const md = mctx.createImageData(LADO, LADO);
  for (let i = 0; i < n; i++) {
    md.data[i * 4] = 255; md.data[i * 4 + 1] = 255; md.data[i * 4 + 2] = 255;
    md.data[i * 4 + 3] = alfa[i];
  }
  mctx.putImageData(md, 0, 0);

  if (motivo) {
    return {
      alfa: null, ok: false, cobertura: Number(real.toFixed(3)), filo, trozos, areas, motivo,
      cruda: mc, entrada,
    };
  }

  // 6. alfa al tamaño de la foto, con el borde suavizado
  const grande = document.createElement('canvas');
  grande.width = lienzo.width; grande.height = lienzo.height;
  const g = grande.getContext('2d');
  g.imageSmoothingQuality = 'high';
  g.filter = `blur(${Math.max(0.6, (lienzo.width / LADO) * 0.7).toFixed(2)}px)`;
  g.drawImage(mc, caja.dx, caja.dy, caja.dw, caja.dh, 0, 0, lienzo.width, lienzo.height);

  return {
    alfa: grande,
    ok: true,
    cobertura: Number(real.toFixed(3)),
    filo,
    trozos,
    areas,
    motivo: null,
    // la máscara calibrada a 320, tal como la vio el modelo: sirve para depurar y para el banco
    cruda: mc,
    // la entrada exacta que recibió el modelo (mismo motivo: depurar sin adivinar)
    entrada: entrada,
  };
};

/** Caja del contenido (alfa > 20) en coordenadas del lienzo; null si el alfa está vacío. */
export const cajaDeContenido = (alfa, margen = 0.04) => {
  if (!alfa) return null;
  const { width: w, height: h } = alfa;
  const datos = alfa.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, w, h).data;
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (datos[(y * w + x) * 4 + 3] > 20) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
  }
  if (x1 < 0) return null;
  const mx = (x1 - x0) * margen, my = (y1 - y0) * margen;
  return {
    x: Math.max(0, x0 - mx),
    y: Math.max(0, y0 - my),
    ancho: Math.min(w, x1 + mx) - Math.max(0, x0 - mx),
    alto: Math.min(h, y1 + my) - Math.max(0, y0 - my),
  };
};
