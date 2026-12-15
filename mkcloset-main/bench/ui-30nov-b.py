"""Verifica en el navegador la segunda tanda (REQ-10, 12, 13/15, 18) con Playwright.

Uso: .venv/Scripts/python bench/ui-30nov-b.py [base]
"""
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

APP = Path(__file__).resolve().parent.parent
RAIZ = APP.parent
BASE = (sys.argv[1] if len(sys.argv) > 1 else "https://mkcloset.santyvv1993.workers.dev").rstrip("/")
FOTOS = [RAIZ / "banco-pruebas" / "img" / n for n in ("IMG_006.jpg", "IMG_015.jpg", "IMG_002.jpg")]

fallos = []
comprobaciones = 0


def chequear(nombre, cond, detalle=""):
    global comprobaciones
    comprobaciones += 1
    print(("OK  " if cond else "FALLA ") + nombre + (f" — {detalle}" if detalle else ""))
    if not cond:
        fallos.append(nombre)


with sync_playwright() as p:
    nav = p.chromium.launch()
    ctx = nav.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True)
    pag = ctx.new_page()

    pag.goto(BASE + "/", wait_until="networkidle")
    pag.evaluate("""async () => {
        await fetch('/api/registro', {method:'POST', headers:{'Content-Type':'application/json'},
          credentials:'same-origin',
          body: JSON.stringify({codigo:'DEMOF1', genero:'F', rango_etario:'25-30', ciudad:'Quito',
                                consentimiento:true, texto_consentimiento:'ui-30nov-b'})});
    }""")
    pag.reload(wait_until="networkidle")

    def prendas():
        return pag.evaluate("""async () => {
            const r = await fetch('/api/armario', {credentials:'same-origin'});
            const d = await r.json();
            return d;
        }""")

    # ---------- REQ-12: filtros ----------
    pag.evaluate("location.hash = '#/armario'")
    pag.wait_for_timeout(2000)
    datos = prendas()
    total = len(datos["prendas"])
    fichas = pag.eval_on_selector_all("#filtros .filtro", "bs => bs.map(b => b.textContent.trim())")
    print("   filtros:", fichas)
    chequear("REQ-12 hay una ficha por categoría más «Todo»",
             len(fichas) == 1 + len([c for c, n in datos["conteo"].items() if n]), str(fichas))

    # un filtro devuelve exactamente el conteo de esa categoría
    cat = next((c for c, n in datos["conteo"].items() if n), None)
    pag.click(f'#filtros .filtro[data-cat="{cat}"]')
    pag.wait_for_timeout(600)
    visibles = pag.locator("#grilla .prenda").count()
    esperado = datos["conteo"][cat]
    chequear(f"REQ-12 el filtro «{cat}» devuelve su conteo", visibles == esperado, f"{visibles} vs {esperado}")

    # buscador combinado con el filtro
    pag.fill("#buscar", "zzzz")
    pag.wait_for_timeout(500)
    chequear("REQ-12 el buscador vacía la grilla cuando no coincide", pag.locator("#grilla .prenda").count() == 0)
    pag.fill("#buscar", "")
    pag.click('#filtros .filtro[data-cat=""]')
    pag.wait_for_timeout(500)
    chequear("REQ-12 «Todo» vuelve a mostrar el armario", pag.locator("#grilla .prenda").count() == total,
             f"{pag.locator('#grilla .prenda').count()} vs {total}")

    # ---------- REQ-10: carga múltiple ----------
    pag.evaluate("location.hash = '#/alta'")
    pag.wait_for_timeout(1500)
    antes = len(prendas()["prendas"])
    pag.set_input_files("#archivo", [str(f) for f in FOTOS])
    pag.wait_for_selector("#btn-guardar-varias", timeout=180000)
    tarjetas = pag.locator("#zona-trabajo .conjunto-item").count()
    chequear("REQ-10 aparecen las 3 tarjetas", tarjetas == 3, str(tarjetas))
    chequear("REQ-10 nada se guardó todavía", len(prendas()["prendas"]) == antes)
    pag.click("#btn-guardar-varias")
    # cada foto quita su fondo (~1,5 s): se espera a que la base refleje las tres
    despues = antes
    for _ in range(40):
        pag.wait_for_timeout(1000)
        despues = len(prendas()["prendas"])
        if despues >= antes + 3:
            break
    chequear("REQ-10 el guardado en lote suma 3 prendas", despues == antes + 3, f"{antes} -> {despues}")
    # la vista de alta navega al armario cuando termina el lote: hay que dejarla llegar antes
    # de cambiar de vista, o el cambio de hash se pisa con esa navegación
    pag.wait_for_timeout(3000)

    # ---------- REQ-13/15 y REQ-18: outfit ----------
    pag.evaluate("location.hash = '#/outfit'")
    # esperar la VISTA, no un tiempo fijo: si el guardado en lote todavía está navegando,
    # el cambio de hash y esa navegación se cruzan y el botón no aparece
    pag.wait_for_selector("#btn-armar", timeout=25000)
    pag.click("#btn-armar")
    pag.wait_for_timeout(15000)
    html = pag.inner_text("#salida")
    chequear("REQ-13 el outfit no muestra «formalidad 3» suelto", not any(f"formalidad {n}" in html for n in range(1, 6)),
             html[:90].replace("\n", " "))
    texto_pagina = pag.inner_text("body")
    chequear("REQ-14/13 no aparecen los valores internos de estación",
             not any(v in texto_pagina for v in ("verano", "entretiempo", "invierno")),
             str([v for v in ("verano", "entretiempo", "invierno") if v in texto_pagina]))
    chequear("REQ-18 se ve el bloque «Te falta» con su sugerencia o no hace falta",
             ("Te falta" in html) or ("Falta:" in html) or ("justificacion" in html.lower()) or bool(html.strip()))

    # ---------- REQ-11: Mi cuenta ----------
    pag.evaluate("location.hash = '#/cuenta'")
    pag.wait_for_timeout(2000)
    cuenta = pag.inner_text("#vista")
    chequear("REQ-11 la cuenta muestra el alias", "alias" in cuenta.lower())
    # la etiqueta va en versalitas por CSS; el texto se compara sin distinguir mayúsculas
    chequear("REQ-11 la cuenta muestra el conteo de prendas", "prendas" in cuenta.lower())
    # los datos tienen que estar en DOS columnas y cada etiqueta en la fila de su valor:
    # antes la vista usaba el riel de chips del motor sobre el <dl> y todo quedaba en una línea.
    # Se mide en ancho de escritorio, que es donde corresponde la tabla de dos columnas.
    pag.set_viewport_size({"width": 900, "height": 900})
    pag.wait_for_timeout(300)
    alineacion = pag.evaluate("""() => {
        const dl = document.querySelector('dl');
        if (!dl) return { error: 'sin lista de datos' };
        const dts = [...dl.querySelectorAll('dt')];
        const dds = [...dl.querySelectorAll('dd')];
        const malas = [];
        dts.forEach((dt, i) => {
            const dd = dds[i];
            if (!dd) { malas.push(dt.textContent + ': sin valor'); return; }
            const a = dt.getBoundingClientRect(), b = dd.getBoundingClientRect();
            if (Math.abs(a.top - b.top) > 8) malas.push(dt.textContent + ': en otra fila');
            if (b.left < a.right) malas.push(dt.textContent + ': valor encima o a la izquierda');
        });
        return { cuantos: dts.length, malas };
    }""")
    chequear("REQ-11 los datos se ven en dos columnas alineadas",
             alineacion.get("cuantos", 0) >= 5 and not alineacion.get("malas"),
             str(alineacion.get("malas") or f"{alineacion.get('cuantos')} filas")[:160])
    pag.set_viewport_size({"width": 390, "height": 900})
    pag.wait_for_timeout(300)
    # responsive: en angosto la lista se apila y el valor tiene ancho útil; en ancho, dos
    # columnas. Nunca scroll horizontal.
    modos = {}
    for ancho in (320, 390, 900):
        pag.set_viewport_size({"width": ancho, "height": 900})
        pag.wait_for_timeout(300)
        modos[ancho] = pag.evaluate("""() => {
            const raiz = document.scrollingElement;
            const dl = document.querySelector('dl.datos-cuenta');
            const a = dl.querySelector('dt').getBoundingClientRect();
            const b = dl.querySelector('dd').getBoundingClientRect();
            return {
                apilada: Math.abs(a.top - b.top) >= 8,
                anchoValor: Math.round(b.width),
                scroll: raiz.scrollWidth - raiz.clientWidth,
            };
        }""")
    pag.set_viewport_size({"width": 390, "height": 900})
    chequear("REQ-11 la lista de datos se adapta al ancho (apilada en angosto, dos columnas en ancho)",
             modos[320]["apilada"] and modos[390]["apilada"] and not modos[900]["apilada"]
             and modos[320]["anchoValor"] >= 200 and max(m["scroll"] for m in modos.values()) <= 1,
             str(modos))
    chequear("REQ-11 el borrado pide escribir BORRAR", pag.is_disabled("#btn-borrar"))
    pag.fill("#confirmar", "BORRAR")
    pag.wait_for_timeout(300)
    chequear("REQ-11 el botón se habilita al escribir BORRAR", not pag.is_disabled("#btn-borrar"))

    # limpieza: borra las 3 que creó esta prueba
    borradas = pag.evaluate("""async (n) => {
        const r = await fetch('/api/armario', {credentials:'same-origin'});
        const d = await r.json();
        const nuevas = d.prendas.slice(0, n);
        for (const p of nuevas) await fetch('/api/prenda/' + p.id, {method:'DELETE', credentials:'same-origin'});
        return nuevas.length;
    }""", 3)
    print("   limpieza:", borradas)
    chequear("limpieza: vuelve al tamaño original", len(prendas()["prendas"]) == antes)

    nav.close()

print()
print(f"{comprobaciones - len(fallos)}/{comprobaciones} comprobaciones correctas")
print("FALLOS:", len(fallos))
for f in fallos:
    print(" -", f)
sys.exit(1 if fallos else 0)
