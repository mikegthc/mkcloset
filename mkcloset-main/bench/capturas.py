"""Capturas de la app en un Chrome headless propio (CDP por websocket).

Uso: py bench/capturas.py [base] [salida/]
Deja, a 390x844 (celular): registro.png, armario.png, outfit.png, alta.png,
alta-deteccion.png (la tarjeta del modelo, sin guardar), cuenta.png,
cuenta-borrado-deshabilitado.png y cuenta-borrado.png.
"""
import asyncio
import base64
import json
import os
import subprocess
import sys
import tempfile
import time
import urllib.request
from pathlib import Path

CHROME = r"C:/Program Files/Google/Chrome/Application/chrome.exe"
PUERTO = 9333
FOTO = Path(__file__).resolve().parent.parent.parent / "banco-pruebas" / "img" / "IMG_006.jpg"


async def cdp(ws, metodo, **params):
    ws_id = cdp.n = getattr(cdp, "n", 0) + 1
    await ws.send(json.dumps({"id": ws_id, "method": metodo, "params": params}))
    while True:
        msg = json.loads(await ws.recv())
        if msg.get("id") == ws_id:
            if "error" in msg:
                raise RuntimeError(f"{metodo}: {msg['error']}")
            return msg.get("result", {})


async def principal(ws, base, salida):
    await cdp(ws, "Emulation.setDeviceMetricsOverride", width=390, height=844, deviceScaleFactor=2, mobile=True)
    await cdp(ws, "Page.enable")

    async def ir(hash_):
        await cdp(ws, "Runtime.evaluate", expression=f"location.hash='{hash_}'")
        await asyncio.sleep(2.2)

    async def foto(nombre):
        r = await cdp(ws, "Page.captureScreenshot", format="png")
        destino = Path(salida) / f"{nombre}.png"
        destino.parent.mkdir(parents=True, exist_ok=True)
        destino.write_bytes(base64.b64decode(r["data"]))
        print("->", destino)

    await cdp(ws, "Page.navigate", url=base + "/")
    await asyncio.sleep(2.0)
    await foto("registro")

    # registro por la API (la cookie HttpOnly la pone el Worker) y recarga
    js = f"""
      fetch('/api/registro', {{
        method: 'POST', headers: {{'Content-Type': 'application/json'}},
        credentials: 'same-origin',
        body: JSON.stringify({{codigo: 'DEMOM1', genero: 'M', rango_etario: '31-40', ciudad: 'Quito',
          consentimiento: true, texto_consentimiento: 'captura'}})
      }}).then(r => r.status).then(s => location.reload(), e => console.error(e));
    """
    await cdp(ws, "Runtime.evaluate", expression=js)
    await asyncio.sleep(4.0)
    await foto("armario")

    await ir("#/outfit")
    await cdp(ws, "Runtime.evaluate", expression="document.getElementById('btn-armar').click()")
    await asyncio.sleep(6.0)
    await foto("outfit")

    await ir("#/alta")
    await foto("alta")

    # Alta con detección: la tarjeta con lo que el modelo clasificó es lo que pide el
    # Anexo D. Se sube una foto real y NO se guarda: detectar no escribe (REQ-01), así
    # que el armario queda igual.
    if FOTO.exists():
        await cdp(ws, "DOM.enable")
        raiz = (await cdp(ws, "DOM.getDocument", depth=1))["root"]["nodeId"]
        nodo = (await cdp(ws, "DOM.querySelector", nodeId=raiz, selector="input#archivo"))["nodeId"]
        await cdp(ws, "DOM.setFileInputFiles", nodeId=nodo, files=[str(FOTO)])
        await cdp(ws, "Runtime.evaluate",
                  expression="document.querySelector('#archivo').dispatchEvent(new Event('change',{bubbles:true}))")
        for _ in range(90):
            await asyncio.sleep(1)
            listo = await cdp(ws, "Runtime.evaluate", returnByValue=True,
                              expression="!!document.getElementById('btn-guardar')")
            if listo["result"]["value"]:
                break
        await asyncio.sleep(0.5)
        # centrado: la barra de navegación es fija y tapaba el botón al alinear al final
        await cdp(ws, "Runtime.evaluate", expression="""
          document.getElementById('btn-guardar').scrollIntoView({block: 'center'})
        """)
        await asyncio.sleep(0.6)
        await foto("alta-deteccion")
    else:
        print("falta la foto de prueba, se omite alta-deteccion:", FOTO)

    # Mi Cuenta (REQ-11): es la pantalla que el Anexo D pide con el borrado.
    # Se captura la ficha completa y después el bloque de borrado en sus dos estados,
    # con el botón a la vista: deshabilitado y habilitado solo al escribir BORRAR.
    await ir("#/cuenta")
    await asyncio.sleep(1.0)
    await foto("cuenta")
    await cdp(ws, "Runtime.evaluate", expression="""
      document.getElementById('btn-borrar').scrollIntoView({block: 'center'})
    """)
    await asyncio.sleep(0.8)
    await foto("cuenta-borrado-deshabilitado")
    estado1 = await cdp(ws, "Runtime.evaluate", returnByValue=True, expression="""
      (() => {
        const b = document.getElementById('btn-borrar');
        return {deshabilitado: b.disabled, borde: getComputedStyle(b).borderTopColor};
      })()
    """)
    print("   sin escribir BORRAR:", estado1["result"]["value"])
    await cdp(ws, "Runtime.evaluate", expression="""
      (() => {
        const c = document.querySelector('#confirmar');
        c.value = 'BORRAR';
        c.dispatchEvent(new Event('input', {bubbles: true}));
        document.getElementById('btn-borrar').scrollIntoView({block: 'center'});
      })()
    """)
    await asyncio.sleep(0.8)
    await foto("cuenta-borrado")
    estado2 = await cdp(ws, "Runtime.evaluate", returnByValue=True, expression="""
      (() => {
        const b = document.getElementById('btn-borrar');
        return {deshabilitado: b.disabled, borde: getComputedStyle(b).borderTopColor};
      })()
    """)
    print("   con BORRAR escrito:", estado2["result"]["value"])


async def main():
    base = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8791"
    salida = sys.argv[2] if len(sys.argv) > 2 else "bench/out"
    perfil = tempfile.mkdtemp(prefix="mkcloset-chrome-")
    proc = subprocess.Popen([
        CHROME, "--headless=new", f"--remote-debugging-port={PUERTO}",
        f"--user-data-dir={perfil}", "--no-first-run", "--no-default-browser-check",
        "--hide-scrollbars", "--force-device-scale-factor=2", "about:blank",
    ], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        for _ in range(40):
            try:
                with urllib.request.urlopen(f"http://127.0.0.1:{PUERTO}/json/list", timeout=1) as r:
                    objetivos = json.load(r)
                paginas = [t for t in objetivos if t["type"] == "page"]
                if paginas:
                    break
            except Exception:
                pass
            time.sleep(0.4)
        else:
            raise SystemExit("chrome no arrancó")

        import websockets
        async with websockets.connect(paginas[0]["webSocketDebuggerUrl"], max_size=40_000_000) as ws:
            await principal(ws, base, salida)
    finally:
        proc.terminate()


if __name__ == "__main__":
    os.environ.setdefault("PYTHONUTF8", "1")
    asyncio.run(main())
