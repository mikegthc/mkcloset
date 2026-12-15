// El pipeline de la foto (FRONTEND §3): redimensiona, comprime a ≤200 KB, elimina EXIF y
// produce además la miniatura de 256 px que sí se guarda.
import { cajaDeContenido } from './fondo.js';

const LADO = 1024;
const LADO_MINI = 256;
const PESO_MAXIMO = 200 * 1024;

const aBlob = (canvas, calidad) =>
  new Promise((res) => canvas.toBlob((b) => res(b), 'image/jpeg', calidad));

const base64 = (blob) =>
  new Promise((res, rej) => {
    const fr = new FileReader();
    fr.onload = () => res(String(fr.result).split(',')[1]);
    fr.onerror = rej;
    fr.readAsDataURL(blob);
  });

const dataUrl = (blob) =>
  new Promise((res, rej) => {
    const fr = new FileReader();
    fr.onload = () => res(String(fr.result));
    fr.onerror = rej;
    fr.readAsDataURL(blob);
  });

const dibujar = (fuente, lado) => {
  const { width: w, height: h } = fuente;
  const escala = Math.min(1, lado / Math.max(w, h));
  const c = document.createElement('canvas');
  c.width = Math.round(w * escala);
  c.height = Math.round(h * escala);
  const ctx = c.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(fuente, 0, 0, c.width, c.height);
  return c;
};

/**
 * Balance de blancos por gris-medio antes de mandar la foto (§3 del frontend).
 *
 * Por qué: medido sobre el lote de Michael, la luz incandescente de una casa corre el
 * ancla del color y el modelo lee «blanco» como «beige» y «marino» como «negro» (color
 * 100 % con luz de estudio, 80 % con luz cálida). La prenda y la categoría no se
 * afectan: el problema es solo el color, y se corrige acá, en el cliente.
 *
 * Cómo: se muestrean los píxeles que parecen neutros (ni negro ni quemado, sin
 * saturación) y se igualan los promedios de canal. Si no hay muestra suficiente o el
 * ajuste sería cosmético (<3 %), la foto pasa sin tocar.
 */
const GANANCIA_MIN = 0.75;
const GANANCIA_MAX = 1.35;
const MUESTRA_MINIMA = 200;

export const balanceDeBlancos = (canvas) => {
  const ctx = canvas.getContext('2d');
  const { width: ancho, height: alto } = canvas;
  const datos = ctx.getImageData(0, 0, ancho, alto);
  const px = datos.data;

  const paso = Math.max(1, Math.floor(Math.sqrt((ancho * alto) / 40000)));
  let sumaR = 0, sumaG = 0, sumaB = 0, n = 0;
  for (let y = 0; y < alto; y += paso) {
    for (let x = 0; x < ancho; x += paso) {
      const i = (y * ancho + x) * 4;
      const r = px[i], g = px[i + 1], b = px[i + 2];
      const lum = (r + g + b) / 3;
      if (lum < 40 || lum > 245) continue;           // sombra o quemado: no informa
      const mayor = Math.max(r, g, b), menor = Math.min(r, g, b);
      if (mayor > 0 && menor < mayor * 0.6) continue; // saturado: probablemente la prenda
      sumaR += r; sumaG += g; sumaB += b; n++;
    }
  }
  if (n < MUESTRA_MINIMA) return { aplicado: false, ganancias: [1, 1, 1], muestras: n };

  const mR = sumaR / n, mG = sumaG / n, mB = sumaB / n;
  const objetivo = (mR + mG + mB) / 3;
  const limitar = (v) => Math.min(GANANCIA_MAX, Math.max(GANANCIA_MIN, v));
  const gR = limitar(objetivo / mR), gG = limitar(objetivo / mG), gB = limitar(objetivo / mB);

  if (Math.max(Math.abs(gR - 1), Math.abs(gG - 1), Math.abs(gB - 1)) < 0.03) {
    return { aplicado: false, ganancias: [1, 1, 1], muestras: n };
  }

  for (let i = 0; i < px.length; i += 4) {
    px[i] = Math.min(255, px[i] * gR);
    px[i + 1] = Math.min(255, px[i + 1] * gG);
    px[i + 2] = Math.min(255, px[i + 2] * gB);
  }
  ctx.putImageData(datos, 0, 0);
  return {
    aplicado: true,
    ganancias: [Number(gR.toFixed(3)), Number(gG.toFixed(3)), Number(gB.toFixed(3))],
    muestras: n,
  };
};

/** Devuelve { imagen (base64 jpeg ≤200 KB), mime, miniatura (data URL 256 px), peso, ancho, alto, balance } */
export const procesar = async (archivo) => {
  const bitmap = await createImageBitmap(archivo);
  const grande = dibujar(bitmap, LADO);
  const balance = balanceDeBlancos(grande);

  let calidad = 0.8;
  let blob = await aBlob(grande, calidad);
  let intentos = 0;
  while (blob && blob.size > PESO_MAXIMO && intentos < 8) {
    calidad = Math.max(0.4, calidad - 0.1);
    blob = await aBlob(grande, calidad);
    intentos++;
  }

  // si con calidad mínima todavía pesa demasiado, se reduce el lado mayor
  if (blob && blob.size > PESO_MAXIMO) {
    const menor = dibujar(grande, 768);
    blob = await aBlob(menor, 0.7);
  }

  // la miniatura sale del lienzo ya corregido, para que el armario muestre el mismo color
  const mini = dibujar(grande, LADO_MINI);
  const blobMini = await aBlob(mini, 0.72);

  return {
    imagen: await base64(blob),
    mime: 'image/jpeg',
    miniatura: await dataUrl(blobMini),
    peso: blob.size,
    pesoMini: blobMini.size,
    ancho: grande.width,
    alto: grande.height,
    calidad: Number(calidad.toFixed(2)),
    intentos,
    balance,
    // el lienzo se queda en memoria del navegador: de acá se recorta la miniatura de cada
    // prenda cuando la foto es de un conjunto (ver `recortar`)
    lienzo: grande,
  };
};

/**
 * Recorta la prenda y le aplica el alfa de la segmentación.
 *
 * `caja` viene del modelo de visión ([ymin, xmin, ymax, xmax], 0-1000) cuando la foto trae
 * varias prendas. Si no hay caja (una prenda sola), el recorte se saca de la caja del contenido
 * del alfa: así la prenda llena la tarjeta en vez de quedar chiquita en una esquina, que era el
 * otro defecto que se vio en el teléfono.
 *
 * Devuelve un PNG 3:4 de 256×341 (con transparencia si hay alfa), o null si no hay qué recortar.
 * Es el único momento en que la foto completa existe: el servidor la descarta (§10).
 */
const LADO_MINI_ANCHO = 256;
const LADO_MINI_ALTO = 341;
const MARGEN_CAJA = 0.06; // el modelo recorta al ras; un poco de aire la hace legible

export const recortar = (foto, caja, alfa = null) => {
  const lienzo = foto?.lienzo;
  if (!lienzo) return null;

  const W = lienzo.width, H = lienzo.height;
  let x0, y0, ancho, alto;

  if (Array.isArray(caja) && caja.length === 4) {
    const n = caja.map(Number);
    if (!n.every((v) => Number.isFinite(v))) return null;
    const ymin = Math.min(n[0], n[2]) / 1000 * H;
    const ymax = Math.max(n[0], n[2]) / 1000 * H;
    const xmin = Math.min(n[1], n[3]) / 1000 * W;
    const xmax = Math.max(n[1], n[3]) / 1000 * W;
    const my = (ymax - ymin) * MARGEN_CAJA, mx = (xmax - xmin) * MARGEN_CAJA;
    x0 = xmin - mx; y0 = ymin - my; ancho = (xmax - xmin) + 2 * mx; alto = (ymax - ymin) + 2 * my;
  } else if (alfa) {
    const c = cajaDeContenido(alfa);
    if (!c) return null;
    x0 = c.x; y0 = c.y; ancho = c.ancho; alto = c.alto;
  } else {
    return null;
  }
  if (!(ancho > 8 && alto > 8)) return null;

  // proporción 3:4 extendiendo el lado corto, para no deformar la prenda
  const objetivo = LADO_MINI_ANCHO / LADO_MINI_ALTO;
  if (ancho / alto < objetivo) {
    const nuevo = alto * objetivo;
    x0 -= (nuevo - ancho) / 2; ancho = nuevo;
  } else {
    const nuevo = ancho / objetivo;
    y0 -= (nuevo - alto) / 2; alto = nuevo;
  }

  // recortar al marco de la foto: si la caja se salía, la proporción se recompone al dibujar
  const rx0 = Math.max(0, x0), ry0 = Math.max(0, y0);
  const rx1 = Math.min(W, x0 + ancho), ry1 = Math.min(H, y0 + alto);
  if (rx1 - rx0 < 8 || ry1 - ry0 < 8) return null;

  const c = document.createElement('canvas');
  c.width = LADO_MINI_ANCHO;
  c.height = LADO_MINI_ALTO;
  const ctx = c.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  // «cubrir» el lienzo: si el recorte quedó más ancho o más alto, se centra y se sale un poco
  const escala = Math.max(LADO_MINI_ANCHO / (rx1 - rx0), LADO_MINI_ALTO / (ry1 - ry0));
  const dw = (rx1 - rx0) * escala, dh = (ry1 - ry0) * escala;
  ctx.drawImage(lienzo, rx0, ry0, rx1 - rx0, ry1 - ry0,
    (LADO_MINI_ANCHO - dw) / 2, (LADO_MINI_ALTO - dh) / 2, dw, dh);

  // la transparencia se recorta con la MISMA geometría, así el alfa queda alineado al píxel
  if (alfa) {
    ctx.globalCompositeOperation = 'destination-in';
    ctx.drawImage(alfa, rx0, ry0, rx1 - rx0, ry1 - ry0,
      (LADO_MINI_ANCHO - dw) / 2, (LADO_MINI_ALTO - dh) / 2, dw, dh);
    ctx.globalCompositeOperation = 'source-over';
    return c.toDataURL('image/png');
  }
  return c.toDataURL('image/jpeg', 0.72);
};
