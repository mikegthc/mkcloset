"""Captura la vista del outfit para revisar la composición (REQ-17).

Uso: .venv/Scripts/python bench/captura-outfit.py [base]
"""
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

APP = Path(__file__).resolve().parent.parent
BASE = (sys.argv[1] if len(sys.argv) > 1 else "https://mkcloset.santyvv1993.workers.dev").rstrip("/")
SALIDA = APP / "bench" / "out" / "composicion"

with sync_playwright() as p:
    nav = p.chromium.launch()
    ctx = nav.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True)
    pag = ctx.new_page()
    pag.goto(BASE + "/", wait_until="networkidle")
    pag.evaluate("""async () => {
        await fetch('/api/registro', {method:'POST', headers:{'Content-Type':'application/json'},
          credentials:'same-origin',
          body: JSON.stringify({codigo:'DEMOF1', genero:'F', rango_etario:'25-30', ciudad:'Quito',
                                consentimiento:true, texto_consentimiento:'captura composicion'})});
    }""")
    pag.reload(wait_until="networkidle")
    pag.evaluate("location.hash = '#/outfit'")
    pag.wait_for_timeout(2000)
    pag.click("#btn-armar")
    pag.wait_for_timeout(12000)
    SALIDA.parent.mkdir(parents=True, exist_ok=True)
    pag.screenshot(path=str(SALIDA.with_suffix(".png")), full_page=True)
    print("->", SALIDA.with_suffix(".png"))
    print("composicion visible:", pag.locator("figure.composicion").count())
    nav.close()
