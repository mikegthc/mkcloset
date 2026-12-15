"""Recorrido de alta por el navegador real: elige una foto, la procesa, la manda y lee la tarjeta.

Es la única prueba que junta las tres piezas que se tocaron: `foto.js` (balance de blancos),
la API de visión y la tarjeta de confirmación. Usa una foto con luz cálida para que se vea
la corrección en la línea de peso.

Uso:  python bench/alta_navegador.py [base] [foto]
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

CHROME = r"C:/Program Files/Google/Chrome/Application/chrome.exe"
PUERTO = 9336
APP = Path(__file__).resolve().parent.parent
RAIZ = APP.parent
FOTO = RAIZ / "banco-pruebas" / "img-degradadas" / "IMG_2467-calida.jpg"


async def cdp(ws, metodo, **params):
    i = cdp.n = getattr(cdp, "n", 0) + 1
    await ws.send(json.dumps({"id": i, "method": metodo, "params": params}))
    while True:
        msg = json.loads(await ws.recv())
        if msg.get("id") == i:
            if "error" in msg:
                raise RuntimeError(f"{metodo}: {msg['error']}")
            return msg.get("result", {})


async def evaluar(ws, expr, esperar=False):
    r = await cdp(ws, "Runtime.evaluate", expression=expr, awaitPromise=esperar, returnByValue=True)
    return r.get("result", {}).get("value")


async def principal(ws, base, foto, salida):
    await cdp(ws, "Emulation.setDeviceMetricsOverride", width=390, height=844, deviceScaleFactor=2, mobile=True)
    await cdp(ws, "Page.enable")
    await cdp(ws, "DOM.enable")
    await cdp(ws, "Page.navigate", url=base + "/")
    await asyncio.sleep(2.0)

    # sesión por la API (la cookie HttpOnly la pone el Worker) y recarga
    await evaluar(ws, """
      fetch('/api/registro', {method:'POST', headers:{'Content-Type':'application/json'},
        credentials:'same-origin',
        body: JSON.stringify({codigo:'DEMOM1', genero:'M', rango_etario:'31-40', ciudad:'Quito',
          consentimiento:true, texto_consentimiento:'qa-alta'})})
        .then(r => r.status).then(() => location.reload());
    """)
    await asyncio.sleep(4.0)

    armario_antes = await evaluar(ws, "fetch('/api/armario').then(r=>r.json()).then(d=>(d.prendas||[]).map(p=>p.id))", esperar=True) or []

    await evaluar(ws, "location.hash='#/alta'")
    await asyncio.sleep(2.0)

    raiz = (await cdp(ws, "DOM.getDocument", depth=1))["root"]["nodeId"]
    nodo = (await cdp(ws, "DOM.querySelector", nodeId=raiz, selector="input#archivo"))["nodeId"]
    if not nodo:
        print("no encontré el input de archivo")
        return 1
    await cdp(ws, "DOM.setFileInputFiles", nodeId=nodo, files=[str(foto)])
    await evaluar(ws, "document.querySelector('#archivo').dispatchEvent(new Event('change',{bubbles:true}))")

    peso = ""
    for _ in range(40):  # la visión tarda 2-4 s
        await asyncio.sleep(1)
        peso = await evaluar(ws, "document.querySelector('#peso')?.textContent || ''") or ""
        if "KB enviados" in peso:
            break
    print("línea de la foto:", peso or "(no apareció)")

    texto = ""
    for _ in range(40):
        await asyncio.sleep(1)
        texto = await evaluar(ws, "document.querySelector('#zona-trabajo')?.innerText || ''") or ""
        if "guardar" in texto.lower() or "no se pudo" in texto.lower() or "confirm" in texto.lower():
            break
    print("tarjeta:", " | ".join(texto.splitlines()[:6]))

    r = await cdp(ws, "Page.captureScreenshot", format="png")
    destino = Path(salida)
    destino.parent.mkdir(parents=True, exist_ok=True)
    destino.write_bytes(base64.b64decode(r["data"]))
    print("->", destino)

    ok = ("KB enviados" in peso) and ("se corrigió la luz" in peso) and bool(texto.strip())
    print("\nalta por navegador:", "CUMPLE" if ok else "NO CUMPLE")
    return 0 if ok else 1


async def main():
    base = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8791"
    foto = Path(sys.argv[2]) if len(sys.argv) > 2 else FOTO
    salida = sys.argv[3] if len(sys.argv) > 3 else "bench/out/qa/alta-calida.png"
    perfil = tempfile.mkdtemp(prefix="mkcloset-alta-")
    proc = subprocess.Popen([
        CHROME, "--headless=new", f"--remote-debugging-port={PUERTO}",
        f"--user-data-dir={perfil}", "--no-first-run", "--no-default-browser-check",
        "--hide-scrollbars", "--force-device-scale-factor=2", "about:blank",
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
        if not paginas:
            print("chrome no arrancó")
            return 2
        import websockets
        async with websockets.connect(paginas[0]["webSocketDebuggerUrl"], max_size=80_000_000) as ws:
            return await principal(ws, base, foto, salida)
    finally:
        proc.terminate()


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
