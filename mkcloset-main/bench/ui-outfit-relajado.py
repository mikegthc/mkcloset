"""Vista de outfit en el navegador contra el Worker local, con el armario real de Michael.

Comprueba que la tarjeta se pinta con el motor corregido: combinación, trazabilidad y, si
aparece, el aviso de relajación. Deja captura en bench/outfit-relajado.png.

Uso: .venv/Scripts/python bench/ui-outfit-relajado.py [http://127.0.0.1:8791]
"""
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

BASE = (sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8791").rstrip("/")
AQUI = Path(__file__).resolve().parent
fallos = []


def main():
    with sync_playwright() as pw:
        navegador = pw.chromium.launch()
        pagina = navegador.new_page(viewport={"width": 390, "height": 844})
        pagina.goto(BASE + "/#/registro", wait_until="load")
        pagina.wait_for_timeout(800)

        pagina.fill("#codigo", "PRB003")
        pagina.click('label[for="g-f"]')
        pagina.click('label[for="r-3"]')
        pagina.fill("#ciudad", "Quito")
        pagina.check("#consentimiento", force=True)
        pagina.click("#btn-entrar")
        pagina.wait_for_timeout(2500)
        print("tras el alta:", pagina.evaluate("location.hash"))
        if "registro" in pagina.evaluate("location.hash"):
            print("AVISO del form:", pagina.locator("#error, .aviso, .error").all_inner_texts())
            print("consentimiento marcado:", pagina.is_checked("#consentimiento"))

        pagina.evaluate("location.hash = '#/outfit'")
        pagina.wait_for_timeout(1500)
        pagina.locator('label[for="oc-casual"]').click()
        pagina.locator('label[for="cl-templado"]').click()
        pagina.click("#btn-armar")
        pagina.wait_for_timeout(8000)

        salida = pagina.locator("#salida").inner_text()
        print("---- tarjeta ----")
        print(salida[:1000])
        pagina.screenshot(path=str(AQUI / "outfit-relajado.png"), full_page=True)

        if "No hay combinaciones" in salida or "No se pudo armar" in salida:
            fallos.append("la tarjeta salió sin combinaciones (era el bug)")
        if "Revisé" not in salida:
            fallos.append("no aparece «Revisé N combinaciones»")
        if "Te falta" in salida and "calzado" not in salida:
            fallos.append("«te falta» no dice qué falta")

        print("\n" + ("FALLA: " + "; ".join(fallos) if fallos else "vista OK"))
        navegador.close()
    return 1 if fallos else 0


if __name__ == "__main__":
    sys.exit(main())
