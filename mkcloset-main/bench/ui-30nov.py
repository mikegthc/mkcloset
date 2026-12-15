"""Verifica en el navegador real los ajustes del 30-nov (REQ-01 y REQ-14).

Uso: .venv/Scripts/python bench/ui-30nov.py [base]
  REQ-01  subir una foto NO guarda; recargar la página deja el armario igual;
          pulsar Guardar suma exactamente una prenda.
  REQ-14  el selector de estación muestra Cálido/Templado/Frío/Todo el año,
          no los valores internos.
"""
import json
import re
import sys
import urllib.request
from pathlib import Path

from playwright.sync_api import sync_playwright

APP = Path(__file__).resolve().parent.parent
RAIZ = APP.parent
BASE = (sys.argv[1] if len(sys.argv) > 1 else "https://mkcloset.santyvv1993.workers.dev").rstrip("/")
FOTO = RAIZ / "banco-pruebas" / "img" / "IMG_006.jpg"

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
                                consentimiento:true, texto_consentimiento:'ui-30nov'})});
    }""")
    pag.reload(wait_until="networkidle")   # el perfil se relee al cargar: si no, sigue en registro
    pag.evaluate("location.hash = '#/alta'")
    pag.wait_for_timeout(2500)
    print("   hash:", pag.evaluate("location.hash"), "· vista montada:", pag.locator("#archivo").count())

    def prendas():
        return pag.evaluate("""async () => {
            const r = await fetch('/api/armario', {credentials:'same-origin'});
            const d = await r.json();
            return d.prendas.length;
        }""")

    n0 = prendas()
    print("prendas antes:", n0)

    def subir(esperar_guardar=True):
        pag.set_input_files("#archivo", str(FOTO))
        if esperar_guardar:
            pag.wait_for_selector("#btn-guardar", timeout=90000)

    # REQ-01: la detección no escribe
    subir()
    n1 = prendas()
    chequear("REQ-01 la detección no escribe en la base", n1 == n0, f"{n0} -> {n1}")
    chequear("REQ-01 aparece el formulario con Guardar", pag.is_visible("#btn-guardar"))

    # REQ-14: etiquetas de estación en el selector
    etiquetas = pag.eval_on_selector_all("#estacion option", "os => os.map(o => o.textContent)")
    print("   opciones de estación:", etiquetas)
    chequear("REQ-14 el selector muestra Cálido/Templado/Frío/Todo el año",
             etiquetas == ["Cálido", "Templado", "Frío", "Todo el año"], str(etiquetas))
    valores = pag.eval_on_selector_all("#estacion option", "os => os.map(o => o.value)")
    chequear("REQ-14 el valor guardado sigue siendo el interno",
             valores == ["verano", "entretiempo", "invierno", "todo"], str(valores))

    # REQ-01: recargar con la detección abierta no deja residuo
    pag.reload(wait_until="networkidle")
    pag.wait_for_timeout(1500)
    n2 = prendas()
    chequear("REQ-01 recargar la página no deja residuo", n2 == n0, f"{n0} -> {n2}")

    # REQ-01: guardar desde la interfaz suma una
    pag.evaluate("location.hash = '#/alta'")
    pag.wait_for_timeout(1500)
    subir()
    pag.click("#btn-guardar")
    # el guardado incluye quitar el fondo (~1,5 s): se espera a que la base lo refleje
    n3 = n0
    for _ in range(30):
        pag.wait_for_timeout(1000)
        n3 = prendas()
        if n3 != n0:
            break
    chequear("REQ-01 Guardar suma exactamente una prenda", n3 == n0 + 1, f"{n0} -> {n3}")

    # limpieza: se borra la que acaba de crear
    nuevo = pag.evaluate("""async () => {
        const r = await fetch('/api/armario', {credentials:'same-origin'});
        const d = await r.json();
        const p = d.prendas[0];
        await fetch('/api/prenda/' + p.id, {method:'DELETE', credentials:'same-origin'});
        return p.id;
    }""")
    print("   limpieza:", nuevo)
    chequear("limpieza: el armario vuelve a su tamaño", prendas() == n0)

    nav.close()

print()
print(f"{comprobaciones - len(fallos)}/{comprobaciones} comprobaciones correctas")
print("FALLOS:", len(fallos))
for f in fallos:
    print(" -", f)
sys.exit(1 if fallos else 0)
