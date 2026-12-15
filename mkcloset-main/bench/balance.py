"""Comprueba en el navegador que el balance de blancos de `public/foto.js` corrige el color.

Toma la versión «cálida» (luz incandescente) de una prenda blanca, la pasa por el
pipeline real del navegador y mide el desvío de canal antes y después. El desvío es
|media(R) − media(B)|: en una foto neutra debería ser casi cero.

Uso:  python bench/balance.py [http://127.0.0.1:8792] [foto.jpg]
"""
import asyncio
import json
import shutil
import subprocess
import sys
import tempfile
import time
import urllib.request
from pathlib import Path

CHROME = r"C:/Program Files/Google/Chrome/Application/chrome.exe"
PUERTO = 9335
APP = Path(__file__).resolve().parent.parent
RAIZ = APP.parent
PUBLICO = APP / "public"
FOTO = RAIZ / "banco-pruebas" / "img-degradadas" / "IMG_2467-calida.jpg"

JS = """
(async () => {
  const { procesar } = await import('/foto.js');
  const blob = await (await fetch('/_wb.jpg')).blob();
  const archivo = new File([blob], 'calida.jpg', { type: 'image/jpeg' });

  // medias de canal de una imagen, en canvas
  const medias = async (fuente) => {
    const bmp = await createImageBitmap(fuente);
    const c = document.createElement('canvas');
    c.width = bmp.width; c.height = bmp.height;
    const ctx = c.getContext('2d');
    ctx.drawImage(bmp, 0, 0);
    const d = ctx.getImageData(0, 0, c.width, c.height).data;
    let r = 0, g = 0, b = 0, n = 0;
    for (let i = 0; i < d.length; i += 4) { r += d[i]; g += d[i + 1]; b += d[i + 2]; n++; }
    return { r: r / n, g: g / n, b: b / n };
  };

  const antes = await medias(blob);
  const r = await procesar(archivo);
  const bytes = Uint8Array.from(atob(r.imagen), c => c.charCodeAt(0));
  const despues = await medias(new Blob([bytes], { type: 'image/jpeg' }));

  return { balance: r.balance, antes, despues, peso: r.peso, ancho: r.ancho, alto: r.alto };
})()
"""


async def cdp(ws, metodo, **params):
    i = cdp.n = getattr(cdp, "n", 0) + 1
    await ws.send(json.dumps({"id": i, "method": metodo, "params": params}))
    while True:
        msg = json.loads(await ws.recv())
        if msg.get("id") == i:
            if "error" in msg:
                raise RuntimeError(f"{metodo}: {msg['error']}")
            return msg.get("result", {})


async def main():
    base = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8792"
    foto = Path(sys.argv[2]) if len(sys.argv) > 2 else FOTO
    if not foto.exists():
        print("falta la foto:", foto)
        return 2
    expuesta = PUBLICO / "_wb.jpg"
    shutil.copy(foto, expuesta)
    perfil = tempfile.mkdtemp(prefix="mkcloset-wb-")
    proc = subprocess.Popen([
        CHROME, "--headless=new", f"--remote-debugging-port={PUERTO}",
        f"--user-data-dir={perfil}", "--no-first-run", "--no-default-browser-check", "about:blank",
    ], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        paginas = []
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
            await cdp(ws, "Page.navigate", url=base + "/")
            await asyncio.sleep(2.0)
            r = await cdp(ws, "Runtime.evaluate", expression=JS, awaitPromise=True, returnByValue=True)
            datos = r.get("result", {}).get("value") or {"error": r}
            print(json.dumps(datos, indent=2, ensure_ascii=False))
            if datos.get("error"):
                print("\nbalance: NO SE PUDO MEDIR")
                return 1
            a, d = datos["antes"], datos["despues"]
            antes = abs(a["r"] - a["b"])
            despues = abs(d["r"] - d["b"])
            print(f"\ndesvío de canal |R−B|: antes {antes:.1f} · después {despues:.1f}")
            ok = datos["balance"]["aplicado"] and despues < antes * 0.5
            print("balance de blancos:", "CORRIGE" if ok else "NO CORRIGE")
            return 0 if ok else 1
    finally:
        proc.terminate()
        expuesta.unlink(missing_ok=True)


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
