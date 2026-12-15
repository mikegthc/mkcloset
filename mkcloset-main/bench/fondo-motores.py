"""REQ-08 en los dos motores: Chromium y WebKit (Safari/iOS).

Uso: .venv/Scripts/python bench/fondo-motores.py [base]
Comprueba, sobre el alta real:
  - que la segmentación de una foto buena es creíble y que la segunda pasada no repite trabajo,
  - que el recorte es un PNG 3:4 con fondo transparente y prenda opaca,
  - que ese recorte se VE antes de guardar (es el momento en que el usuario decide),
  - que la miniatura guardada es PNG y el modelo se descargó una sola vez.
"""
import base64
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

APP = Path(__file__).resolve().parent.parent
RAIZ = APP.parent
BASE = (sys.argv[1] if len(sys.argv) > 1 else "https://mkcloset.santyvv1993.workers.dev").rstrip("/")
FOTO = RAIZ / "banco-pruebas" / "img-maik" / "IMG_2469.jpg"
b64 = base64.b64encode(FOTO.read_bytes()).decode()

fallos = []
comprobaciones = 0


def chequear(nombre, cond, detalle=""):
    global comprobaciones
    comprobaciones += 1
    print(("OK  " if cond else "FALLA ") + nombre + (f" — {detalle}" if detalle else ""))
    if not cond:
        fallos.append(nombre)


with sync_playwright() as p:
    for motor, lanzar in (("chromium", p.chromium.launch), ("webkit", p.webkit.launch)):
        print(f"\n== {motor}")
        nav = lanzar()
        ctx = nav.new_context(viewport={"width": 390, "height": 844}, is_mobile=(motor == "webkit"))
        pag = ctx.new_page()
        descargas = []
        pag.on("request", lambda r: descargas.append(r.url) if "u2netp.onnx" in r.url else None)
        pag.goto(BASE + "/", wait_until="networkidle")

        r = pag.evaluate(
            """async (b64) => {
                const { procesar, recortar } = await import('/foto.js');
                const { segmentar } = await import('/fondo.js');
                const bytes = Uint8Array.from(atob(b64), (ch) => ch.charCodeAt(0));
                const foto = await procesar(new File([bytes], 'f.jpg', { type: 'image/jpeg' }));
                const a = await segmentar(foto.lienzo);
                const b = await segmentar(foto.lienzo);   // segunda vez: tiene que venir memorizada
                const mini = recortar(foto, null, a.alfa);
                return { ok: a.ok, filo: a.filo, cobertura: a.cobertura,
                         memorizada: a.alfa === b.alfa, motivo: a.motivo,
                         mini: mini || '', tipo: (mini || '').slice(0, 22) };
            }""", b64)

        chequear(f"{motor}: la segmentación de la foto buena es creíble", r["ok"],
                 f"filo {r['filo']}, cobertura {r['cobertura']}, motivo {r['motivo']}")
        chequear(f"{motor}: la segunda pasada sale de la memoria", r["memorizada"])
        chequear(f"{motor}: el recorte es un PNG", r["tipo"].startswith("data:image/png"), r["tipo"])

        medidas = pag.evaluate(
            """async (url) => {
                const img = new Image(); img.src = url; await img.decode();
                const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
                const x = c.getContext('2d'); x.drawImage(img, 0, 0);
                const d = x.getImageData(0, 0, c.width, c.height).data;
                let transparentes = 0, opacos = 0;
                for (let i = 3; i < d.length; i += 4) { if (d[i] < 40) transparentes++; if (d[i] > 200) opacos++; }
                return { ancho: img.width, alto: img.height, transparentes, opacos, total: d.length / 4 };
            }""", r["mini"])
        porc = lambda v: 100 * v / max(1, medidas["total"])
        chequear(f"{motor}: el recorte sale 256×341 (3:4)",
                 medidas["ancho"] == 256 and medidas["alto"] == 341,
                 f"{medidas['ancho']}×{medidas['alto']}")
        chequear(f"{motor}: hay fondo transparente y prenda opaca",
                 porc(medidas["transparentes"]) > 5 and porc(medidas["opacos"]) > 5,
                 f"{porc(medidas['transparentes']):.0f} % transparente / {porc(medidas['opacos']):.0f} % opaco")
        chequear(f"{motor}: el modelo se descargó una sola vez", len(descargas) == 1, str(len(descargas)))

        # el alta real: la miniatura tiene que verse ANTES de guardar
        pag.evaluate("""async () => {
            await fetch('/api/registro', {method:'POST', headers:{'Content-Type':'application/json'},
              credentials:'same-origin',
              body: JSON.stringify({codigo:'DEMOF1', genero:'F', rango_etario:'25-30', ciudad:'Quito',
                                    consentimiento:true, texto_consentimiento:'fondo motores'})});
        }""")
        pag.reload(wait_until="networkidle")
        pag.evaluate("location.hash = '#/alta'")
        pag.wait_for_timeout(1800)
        antes = pag.evaluate("async () => (await (await fetch('/api/armario',{credentials:'same-origin'})).json()).prendas.length")
        pag.set_input_files("#archivo", str(FOTO))
        pag.wait_for_selector("#btn-guardar", timeout=120000)

        previo = pag.evaluate("""() => {
            const img = document.querySelector('.recorte-prenda img');
            return img ? { presente: true, tipo: img.src.slice(0, 22), alto: img.naturalHeight } : { presente: false };
        }""")
        chequear(f"{motor}: el recorte se ve antes de guardar", previo["presente"])
        chequear(f"{motor}: ese recorte previo ya es PNG con transparencia",
                 str(previo.get("tipo", "")).startswith("data:image/png"), str(previo.get("tipo")))

        pag.click("#btn-guardar")
        pag.wait_for_timeout(12000)
        nueva = pag.evaluate("""async () => {
            const d = await (await fetch('/api/armario',{credentials:'same-origin'})).json();
            const p = d.prendas[0];
            return { total: d.prendas.length, prefijo: (p.miniatura || '').slice(0, 22), id: p.id };
        }""")
        chequear(f"{motor}: el alta guardó una prenda", nueva["total"] == antes + 1, f"{antes} -> {nueva['total']}")
        chequear(f"{motor}: la miniatura guardada es PNG", nueva["prefijo"].startswith("data:image/png"), nueva["prefijo"])
        pag.evaluate("""async (id) => { await fetch('/api/prenda/' + id, {method:'DELETE', credentials:'same-origin'}); }""",
                     nueva["id"])
        nav.close()

print()
print(f"{comprobaciones - len(fallos)}/{comprobaciones} comprobaciones correctas")
print("FALLOS:", len(fallos))
for f in fallos:
    print(" -", f)
sys.exit(1 if fallos else 0)
