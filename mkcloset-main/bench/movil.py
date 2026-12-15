"""Recorrido completo en dos motores de móvil: Safari de iPhone (WebKit) y Chrome de Pixel.

El emulador de Android no agrega nada sobre el Chrome que ya se usa en los otros bancos
(mismo motor, Blink). Lo que sí faltaba es WebKit, que es el motor de Safari en iPhone:
ahí se ven los fallos de CSS y de eventos táctiles que en Chrome no aparecen.

Uso:  python bench/movil.py [base] [--solo webkit|chromium]
Deja una captura por pantalla en bench/out/movil/<motor>/.
"""
import json
import sys
import urllib.error
import urllib.request
from pathlib import Path

from playwright.sync_api import sync_playwright

APP = Path(__file__).resolve().parent.parent
RAIZ = APP.parent
FOTO_CALIDA = RAIZ / "banco-pruebas" / "img-degradadas" / "IMG_2467-calida.jpg"
FOTO_PERSONA = RAIZ / "banco-pruebas" / "img-personas" / "IMG_2448.jpg"
SALIDA = APP / "bench" / "out" / "movil"

PERFILES = [
    ("webkit", "iPhone 14"),
    ("chromium", "Pixel 7"),
]


def ir(pagina, ruta, selector, espera=20000, estado="visible"):
    """Cambia de vista por hash y espera a que la pantalla esté montada."""
    pagina.evaluate("r => { location.hash = r }", ruta)
    pagina.wait_for_selector(selector, timeout=espera, state=estado)


def recorrer(pw, navegador, nombre_perfil, base):
    dispositivo = pw.devices[nombre_perfil]
    ctx = navegador.new_context(**dispositivo, locale="es-EC")
    pagina = ctx.new_page()
    errores = []
    pagina.on("console", lambda m: errores.append(m.text) if m.type == "error" else None)
    pagina.on("pageerror", lambda e: errores.append(str(e)))

    res = {"perfil": nombre_perfil, "motor": ctx.browser.browser_type.name}
    destino = SALIDA / ctx.browser.browser_type.name
    destino.mkdir(parents=True, exist_ok=True)

    pagina.goto(base + "/", wait_until="networkidle")
    res["ua"] = pagina.evaluate("navigator.userAgent")[:60]
    res["viewport"] = pagina.evaluate("[innerWidth, innerHeight]")

    estado = pagina.evaluate("""(a) => fetch('/api/registro', {method:'POST',
        headers:{'Content-Type':'application/json'}, credentials:'same-origin',
        body: JSON.stringify({codigo: a.codigo, genero: a.genero, rango_etario:'31-40', ciudad:'Quito',
          consentimiento:true, texto_consentimiento:'qa-movil'})}).then(r=>r.status)""",
                              {"codigo": "DEMOF1", "genero": "F"})
    res["registro"] = estado
    if estado != 200:
        print("AVISO: registro devolvió", estado)
    pagina.reload(wait_until="networkidle")
    pagina.wait_for_timeout(1500)

    antes = pagina.evaluate("fetch('/api/armario').then(r=>r.json()).then(d=>(d.prendas||[]).map(p=>p.id))")

    # 2 · armario
    ir(pagina, "#/armario", ".prenda")
    pagina.wait_for_timeout(1500)
    res["armario_prendas"] = pagina.evaluate("document.querySelectorAll('.prenda').length")
    res["armario_imgs_ok"] = pagina.evaluate(
        "Array.from(document.querySelectorAll('.prenda img')).filter(i=>i.complete && i.naturalWidth>0).length")
    pagina.screenshot(path=str(destino / "1-armario.png"), full_page=False)

    # 3 · outfit
    ir(pagina, "#/outfit", "#btn-armar")
    pagina.click("#btn-armar")
    pagina.wait_for_selector(".resultado", timeout=25000)
    pagina.wait_for_timeout(1200)
    res["outfit_prendas"] = pagina.evaluate("document.querySelectorAll('.resultado .pieza').length")
    res["trazabilidad"] = pagina.evaluate("document.querySelector('.trazabilidad')?.innerText.replace(/\\n/g,' · ') || ''")
    pagina.screenshot(path=str(destino / "2-outfit.png"), full_page=False)

    # 1 · alta de una prenda con foto cálida
    ir(pagina, "#/alta", "#archivo", espera=20000, estado="attached")
    # los dos caminos de entrada de foto: cámara y galería
    res["entradas"] = pagina.evaluate("""Array.from(document.querySelectorAll('input[type=file]'))
        .map(i => ({id: i.id, accept: i.accept, camara: i.getAttribute('capture')}))""")
    res["botones_foto"] = pagina.evaluate("""['btn-camara','btn-galeria'].map(id => {
        const b = document.getElementById(id);
        return b ? b.textContent.trim() : null })""")
    pagina.wait_for_timeout(600)
    pagina.set_input_files("#archivo", str(FOTO_CALIDA))
    pagina.wait_for_selector(".campos-detectados", timeout=40000)
    res["alta_linea"] = pagina.evaluate("document.querySelector('#peso')?.textContent || ''")
    res["alta_campos"] = pagina.evaluate("document.querySelectorAll('.campos-detectados .campo').length")
    pagina.screenshot(path=str(destino / "3-alta.png"), full_page=False)

    # alta de conjunto con una foto de persona
    ir(pagina, "#/alta", "#modo-conjunto")
    pagina.wait_for_selector("#modo-conjunto", state="attached")
    pagina.wait_for_timeout(600)
    # los radios están visualmente ocultos detrás de sus etiquetas (como en la app real):
    # se toca la etiqueta, que es lo que toca una persona
    pagina.click('label[for="modo-conjunto"]')
    pagina.set_input_files("#archivo", str(FOTO_PERSONA))
    try:
        pagina.wait_for_selector(".conjunto-item", timeout=45000)
        res["conjunto_prendas"] = pagina.evaluate("document.querySelectorAll('.conjunto-item').length")
        pagina.screenshot(path=str(destino / "4-conjunto.png"), full_page=False)
    except Exception:
        res["conjunto_prendas"] = 0

    # limpieza: se borra todo lo que apareció en el armario durante la prueba
    despues = pagina.evaluate("fetch('/api/armario').then(r=>r.json()).then(d=>(d.prendas||[]).map(p=>p.id))") or []
    # si la lectura inicial falló, no se borra nada: mejor dejar basura que vaciar un armario sembrado
    nuevas = [i for i in despues if i not in antes] if antes else []
    if not antes:
        print("AVISO: no se pudo leer el armario antes de la prueba; no se limpia nada")
    if nuevas:
        pagina.evaluate("""ids => Promise.all(ids.map(id =>
            fetch('/api/prenda/' + id, {method:'DELETE', credentials:'same-origin'})))""", nuevas)
    res["limpiadas"] = len(nuevas)
    res["errores"] = errores[:5]

    ctx.close()
    return res


def main():
    args = sys.argv[1:]
    base = args[0] if args and args[0].startswith("http") else "http://127.0.0.1:8791"
    solo = args[args.index("--solo") + 1] if "--solo" in args else None
    # Sin servidor no tiene sentido arrancar dos navegadores: se dice qué falta.
    # Un HTTPError (403 del borde con el User-Agent de script) significa que el
    # servidor está; lo que se busca es descartar "no hay nadie escuchando".
    pedido = urllib.request.Request(base + "/api/salud", headers={"User-Agent": "MkCloset-bench/0.1"})
    try:
        urllib.request.urlopen(pedido, timeout=5).read()
    except urllib.error.HTTPError:
        pass
    except Exception:
        print(f"no hay servidor en {base}.\n"
              f"Pasá la base como argumento: py bench/movil.py https://mkcloset.santyvv1993.workers.dev")
        return 2
    resultados = []
    with sync_playwright() as pw:
        for motor, perfil in PERFILES:
            if solo and motor != solo:
                continue
            print(f"== {perfil} ({motor})")
            navegador = getattr(pw, motor)
            b = navegador.launch()
            try:
                r = recorrer(pw, b, perfil, base)
            finally:
                b.close()
            resultados.append(r)
            print(json.dumps(r, ensure_ascii=False, indent=2))

    print("\n== resumen")
    for r in resultados:
        ok = (r["armario_prendas"] >= 8 and r["outfit_prendas"] >= 2
              and "se corrigió la luz" in r.get("alta_linea", "")
              and r.get("conjunto_prendas", 0) >= 2 and not r["errores"])
        print(f"   {r['perfil']:12} armario {r['armario_prendas']} · outfit {r['outfit_prendas']}"
              f" · alta {'ok' if 'se corrigió la luz' in r.get('alta_linea','') else 'FALLA'}"
              f" · conjunto {r.get('conjunto_prendas',0)} · errores {len(r['errores'])} -> "
              + ("CUMPLE" if ok else "NO CUMPLE"))
    return 0 if resultados else 2


if __name__ == "__main__":
    sys.exit(main())
