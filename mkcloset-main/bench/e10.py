"""E10 — la foto que sale del navegador pesa ≤ 200 KB y no lleva EXIF.

Genera una foto grande (4000x3000, ~4 MB), la mete en el input del alta y comprueba,
del lado del navegador, el JPEG resultante: peso, lado mayor y ausencia de segmentos
APP1 (EXIF/XMP) y APP13.

Uso: py bench/e10.py [base]
"""
import asyncio
import base64
import json
import subprocess
import sys
import tempfile
import time
import urllib.request
from pathlib import Path

from PIL import Image
import numpy as np

CHROME = r"C:/Program Files/Google/Chrome/Application/chrome.exe"
PUERTO = 9334
APP = Path(__file__).resolve().parent.parent
FOTO = APP / "bench" / "out" / "grande.jpg"


def generar_foto():
    FOTO.parent.mkdir(parents=True, exist_ok=True)
    if FOTO.exists() and FOTO.stat().st_size > 2_000_000:
        return
    rng = np.random.default_rng(7)
    base = np.zeros((3000, 4000, 3), dtype=np.uint8)
    base[:, :, 0] = 40
    base[:, :, 1] = 70
    base[:, :, 2] = 120
    ruido = rng.integers(0, 60, (3000, 4000, 3), dtype=np.uint8)
    img = Image.fromarray(np.clip(base.astype(int) + ruido, 0, 255).astype(np.uint8))
    exif = img.getexif()
    exif[271] = "MkCloset"
    exif[272] = "camara de prueba"
    exif[270] = "Quito, -0.1807,-78.4678"  # ImageDescription con las coordenadas (mismo efecto que el GPS)
    img.save(FOTO, "JPEG", quality=95, exif=exif)
    print(f"foto de prueba: {FOTO} {FOTO.stat().st_size / 1e6:.1f} MB")


async def cdp(ws, metodo, **params):
    i = cdp.n = getattr(cdp, "n", 0) + 1
    await ws.send(json.dumps({"id": i, "method": metodo, "params": params}))
    while True:
        msg = json.loads(await ws.recv())
        if msg.get("id") == i:
            if "error" in msg:
                raise RuntimeError(f"{metodo}: {msg['error']}")
            return msg.get("result", {})


JS_MEDIR = """
(async () => {
  const { procesar } = await import('/foto.js');
  const blob = await (await fetch('/_e10.jpg')).blob();
  const archivo = new File([blob], 'grande.jpg', { type: 'image/jpeg' });
  const r = await procesar(archivo);
  const bytes = Uint8Array.from(atob(r.imagen), c => c.charCodeAt(0));
  // recorre los segmentos del JPEG buscando APP1 (EXIF/XMP, 0xE1) y APP13 (0xED)
  let i = 2, segmentos = [], exif = false;
  while (i < bytes.length - 4) {
    if (bytes[i] !== 0xFF) { i++; continue; }
    const marca = bytes[i + 1];
    if (marca === 0xD8 || marca === 0xD9) { i += 2; continue; }
    if (marca >= 0xD0 && marca <= 0xD7) { i += 2; continue; }
    const largo = (bytes[i + 2] << 8) | bytes[i + 3];
    if (marca === 0xDA) break;  // empiezan los datos de imagen
    segmentos.push('0x' + marca.toString(16));
    if (marca === 0xE1 || marca === 0xED) exif = true;
    i += 2 + largo;
  }
  return {
    peso: r.peso, pesoMini: r.pesoMini, ancho: r.ancho, alto: r.alto,
    calidad: r.calidad, intentos: r.intentos, segmentos, exif, original: archivo.size,
  };
})()
"""


async def main():
    base = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8791"
    generar_foto()
    expuesta = APP / "public" / "_e10.jpg"
    expuesta.write_bytes(FOTO.read_bytes())
    perfil = tempfile.mkdtemp(prefix="mkcloset-e10-")
    proc = subprocess.Popen([
        CHROME, "--headless=new", f"--remote-debugging-port={PUERTO}",
        f"--user-data-dir={perfil}", "--no-first-run", "--no-default-browser-check", "about:blank",
    ], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        for _ in range(40):
            try:
                with urllib.request.urlopen(f"http://127.0.0.1:{PUERTO}/json/list", timeout=1) as r:
                    paginas = [t for t in json.load(r) if t["type"] == "page"]
                if paginas:
                    break
            except Exception:
                pass
            time.sleep(0.4)
        import websockets
        async with websockets.connect(paginas[0]["webSocketDebuggerUrl"], max_size=80_000_000) as ws:
            await cdp(ws, "Page.enable")
            await cdp(ws, "DOM.enable")
            await cdp(ws, "Page.navigate", url=base + "/#/alta")
            await asyncio.sleep(2.5)
            await cdp(ws, "Runtime.evaluate", expression=f"""
                fetch('/api/registro', {{method:'POST', headers:{{'Content-Type':'application/json'}},
                  credentials:'same-origin', body: JSON.stringify({{codigo:'DEMOF1', genero:'F',
                  rango_etario:'31-40', ciudad:'Quito', consentimiento:true, texto_consentimiento:'e10'}})}})
                  .then(() => location.reload())
            """)
            await asyncio.sleep(3.5)

            r = await cdp(ws, "Runtime.evaluate", expression=JS_MEDIR, awaitPromise=True, returnByValue=True)
            datos = r.get("result", {}).get("value") or {"error": r}
            print(json.dumps(datos, indent=2, ensure_ascii=False))
            ok = (not datos.get("error") and datos["peso"] <= 200 * 1024 and not datos["exif"]
                  and max(datos["ancho"], datos["alto"]) <= 1024)
            print("\nE10:", "CUMPLE" if ok else "NO CUMPLE")
            return 0 if ok else 1
    finally:
        proc.terminate()
        expuesta.unlink(missing_ok=True)


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
