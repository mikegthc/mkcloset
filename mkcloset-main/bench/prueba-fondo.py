"""Prueba el modelo de quitar fondo (REQ-08) en un Chromium real.

Uso: .venv/Scripts/python bench/prueba-fondo.py [base]
Deja bench/out/fondo-antes.png, fondo-despues.png y fondo-recorte.png
"""
import base64
import json
import sys
import time
from pathlib import Path

from playwright.sync_api import sync_playwright

APP = Path(__file__).resolve().parent.parent
RAIZ = APP.parent
BASE = (sys.argv[1] if len(sys.argv) > 1 else "https://mkcloset.santyvv1993.workers.dev").rstrip("/")
FOTO = RAIZ / "banco-pruebas" / "img" / "IMG_001.jpg"
OUT = APP / "bench" / "out"

datos = base64.b64encode(FOTO.read_bytes()).decode()

with sync_playwright() as p:
    nav = p.chromium.launch()
    ctx = nav.new_context(viewport={"width": 520, "height": 640}, device_scale_factor=2)
    pag = ctx.new_page()
    pag.goto(BASE + "/", wait_until="networkidle")

    t0 = time.time()
    resultado = pag.evaluate(
        """async (b64) => {
            const { quitarFondo } = await import('/fondo.js');
            const original = 'data:image/jpeg;base64,' + b64;
            const salida = await quitarFondo(original);
            return { original, salida, igual: salida === original, largo: salida.length };
        }""", datos)
    ms = int((time.time() - t0) * 1000)
    print(f"tiempo total (descarga del modelo incluida): {ms} ms")
    print("largo PNG:", round(resultado["largo"] / 1024, 1), "KB base64")
    print("¿devolvió el original?:", resultado["igual"])

    # segunda pasada: el modelo ya está en caché
    t1 = time.time()
    segunda = pag.evaluate(
        """async (b64) => {
            const { quitarFondo } = await import('/fondo.js');
            return (await quitarFondo('data:image/jpeg;base64,' + b64)).length;
        }""", datos)
    print(f"segunda pasada: {int((time.time() - t1) * 1000)} ms, {round(segunda / 1024, 1)} KB")

    # guardar las dos imágenes para mirarlas
    for nombre, url in (("fondo-antes", resultado["original"]), ("fondo-despues", resultado["salida"])):
        datos_png = base64.b64decode(url.split(",", 1)[1])
        (OUT / f"{nombre}.png").write_bytes(datos_png)
        print("->", OUT / f"{nombre}.png")

    # hoja comparativa con fondo a cuadros para ver la transparencia
    pag.set_content(f"""
      <body style="margin:0;background:#fff;font-family:sans-serif">
        <div style="display:flex;gap:0">
          <div style="width:260px;height:260px;background-image:linear-gradient(45deg,#ddd 25%,transparent 25%,transparent 75%,#ddd 75%),linear-gradient(45deg,#ddd 25%,transparent 25%,transparent 75%,#ddd 75%);background-size:24px 24px;background-position:0 0,12px 12px">
            <img src="{resultado['salida']}" style="width:260px;height:260px;object-fit:contain">
          </div>
          <div style="width:260px;height:260px"><img src="{resultado['original']}" style="width:260px;height:260px;object-fit:contain"></div>
        </div>
      </body>""")
    pag.wait_for_timeout(600)
    pag.screenshot(path=str(OUT / "fondo-comparacion.png"))
    print("->", OUT / "fondo-comparacion.png")
    nav.close()
