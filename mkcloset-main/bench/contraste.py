"""Contraste WCAG AA en los dos temas, en las cinco vistas.

Mide el color calculado de cada texto visible y el fondo opaco más cercano, y exige 4.5:1
(texto normal) o 3:1 (grande). Nació del reporte de Michael del 1-dic: en modo nocturno el
título de cada prenda salía negro sobre la tarjeta café (1,28:1) porque `.prenda` es un
<button> y el navegador le pone su propio color de texto.

Uso: .venv/Scripts/python bench/contraste.py [base]
"""
import sys

from playwright.sync_api import sync_playwright

BASE = (sys.argv[1] if len(sys.argv) > 1 else "https://mkcloset.santyvv1993.workers.dev").rstrip("/")

fallos = []
comprobaciones = 0


def chequear(nombre, cond, detalle=""):
    global comprobaciones
    comprobaciones += 1
    print(("OK    " if cond else "FALLA ") + nombre + (f" — {detalle}" if detalle else ""))
    if not cond:
        fallos.append(nombre)


JS = """() => {
  const aRgb = (s) => {
    const m = s.match(/[\\d.]+/g);
    if (!m) return [0, 0, 0, 1];
    return [+m[0], +m[1], +m[2], m.length > 3 ? +m[3] : 1];
  };
  const lin = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
  const lum = ([r, g, b]) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
  const fondoDe = (el) => {
    let n = el;
    while (n && n !== document.documentElement) {
      const c = aRgb(getComputedStyle(n).backgroundColor);
      if (c[3] > 0.85) return c;
      n = n.parentElement;
    }
    return aRgb(getComputedStyle(document.body).backgroundColor);
  };
  const razon = (a, b) => {
    const l1 = lum(a), l2 = lum(b);
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  };
  const textos = (el) => (typeof el.value === 'string' ? el.value : (el.textContent || '')).trim();

  const objetivo = [...document.querySelectorAll(
    '#vista h1, #vista h2, #vista h3, #vista p, #vista small, #vista strong, #vista dt, #vista dd, ' +
    '#vista button, #vista label, #vista span, #vista li, #vista .ficha, #vista .pieza small, ' +
    '#vista .composicion text, #vista a'
  )].filter((el) => {
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    return textos(el).length > 0 && r.width > 0 && r.height > 0
      && cs.visibility !== 'hidden' && cs.display !== 'none' && Number(cs.opacity) > 0.3;
  });

  const bajas = [];
  for (const el of objetivo) {
    const cs = getComputedStyle(el);
    const tamano = parseFloat(cs.fontSize);
    const grande = tamano >= 24 || (tamano >= 18.66 && (Number(cs.fontWeight) || 400) >= 700);
    const minimo = grande ? 3 : 4.5;
    const r = razon(aRgb(cs.color), fondoDe(el));
    if (r < minimo) {
      bajas.push({
        texto: textos(el).slice(0, 30), etiqueta: el.tagName.toLowerCase() + '.' + String(el.className || '').split(' ')[0],
        color: cs.color, razon: Math.round(r * 100) / 100, minimo,
      });
    }
  }
  return { medidos: objetivo.length, bajas };
}"""

VISTAS = [("armario", None), ("outfit", "#btn-armar"), ("alta", None), ("cuenta", "dl"), ("registro", None)]

with sync_playwright() as p:
    nav = p.chromium.launch()
    for esquema in ("light", "dark"):
        ctx = nav.new_context(viewport={"width": 390, "height": 900}, color_scheme=esquema)
        pag = ctx.new_page()
        pag.goto(BASE + "/", wait_until="networkidle")
        pag.evaluate("""async () => fetch('/api/registro',{method:'POST',headers:{'Content-Type':'application/json'},
            credentials:'same-origin',
            body: JSON.stringify({codigo:'DEMOF1', genero:'F', rango_etario:'25-30', ciudad:'Quito',
                                  consentimiento:true, texto_consentimiento:'qa-contraste'})})""")
        pag.reload(wait_until="networkidle")

        for vista, accion in VISTAS:
            pag.evaluate(f"location.hash = '#/{vista}'")
            pag.wait_for_timeout(2000)
            if accion:
                pag.locator(accion).click()
                pag.wait_for_timeout(7000)
            r = pag.evaluate(JS)
            detalle = "; ".join(f"{b['razon']} {b['etiqueta']} «{b['texto']}»" for b in r["bajas"][:4])
            chequear(f"{esquema}: {vista} — {r['medidos']} textos con contraste AA",
                     not r["bajas"], detalle or f"{r['medidos']} medidos")
        ctx.close()
    nav.close()

print()
print(f"{comprobaciones - len(fallos)}/{comprobaciones} comprobaciones correctas")
print("FALLOS:", len(fallos))
for f in fallos:
    print(" -", f)
sys.exit(1 if fallos else 0)
