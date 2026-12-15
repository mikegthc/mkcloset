"""Capturas en modo claro y oscuro del armario (revisión visual de las miniaturas)."""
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
PUERTO = 9335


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
    base = sys.argv[1] if len(sys.argv) > 1 else "https://mkcloset.santyvv1993.workers.dev"
    salida = Path(sys.argv[2] if len(sys.argv) > 2 else "bench/out/temas")
    salida.mkdir(parents=True, exist_ok=True)
    perfil = tempfile.mkdtemp(prefix="mkcloset-temas-")
    proc = subprocess.Popen([CHROME, "--headless=new", f"--remote-debugging-port={PUERTO}",
                             f"--user-data-dir={perfil}", "--no-first-run", "about:blank"],
                            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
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
        async with websockets.connect(paginas[0]["webSocketDebuggerUrl"], max_size=40_000_000) as ws:
            await cdp(ws, "Page.enable", )
            await cdp(ws, "Emulation.setDeviceMetricsOverride", width=390, height=900, deviceScaleFactor=2, mobile=True)
            await cdp(ws, "Page.navigate", url=base + "/")
            await asyncio.sleep(2.0)
            estado = await cdp(ws, "Runtime.evaluate", awaitPromise=True, returnByValue=True, expression="""
                fetch('/api/registro', {method:'POST', headers:{'Content-Type':'application/json'},
                  credentials:'same-origin', body: JSON.stringify({codigo:'DEMOM1', genero:'M',
                  rango_etario:'31-40', ciudad:'Quito', consentimiento:true, texto_consentimiento:'temas'})})
                  .then(r => fetch('/api/yo')).then(r => r.text())""")
            print("sesión:", estado.get("result", {}).get("value"))

            await cdp(ws, "Runtime.evaluate", expression="location.hash = '#/armario'; location.reload()")
            await asyncio.sleep(3.0)
            for tema, valor in (("oscuro", "dark"), ("claro", "light")):
                await cdp(ws, "Emulation.setEmulatedMedia", features=[{"name": "prefers-color-scheme", "value": valor}])
                await asyncio.sleep(1.6)
                r = await cdp(ws, "Page.captureScreenshot", format="png")
                (salida / f"armario-{tema}.png").write_bytes(base64.b64decode(r["data"]))
                print("->", salida / f"armario-{tema}.png")
    finally:
        proc.terminate()


if __name__ == "__main__":
    asyncio.run(main())
