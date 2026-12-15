"""Alta de conjunto por el navegador real, de punta a punta.

Entra con un código, elige una foto de persona, espera la lista de prendas detectadas,
guarda, y comprueba en el armario que aparecieron con origen 'conjunto'. Al final las
borra para no ensuciar el armario de demostración.

Uso:  python bench/conjunto.py [base] [foto]
"""
import asyncio
import base64
import json
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request
from pathlib import Path

CHROME = r"C:/Program Files/Google/Chrome/Application/chrome.exe"
PUERTO = 9337
APP = Path(__file__).resolve().parent.parent
RAIZ = APP.parent
FOTO = RAIZ / "banco-pruebas" / "img-personas" / "IMG_2448.jpg"  # chaqueta + camiseta + jeans + zapatilla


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


async def principal(ws, base, foto, salida, codigo='DEMOM1', genero='M'):
    await cdp(ws, "Emulation.setDeviceMetricsOverride", width=390, height=844, deviceScaleFactor=2, mobile=True)
    await cdp(ws, "Page.enable")
    await cdp(ws, "DOM.enable")
    await cdp(ws, "Page.navigate", url=base + "/")
    await asyncio.sleep(2.0)

    await evaluar(ws, """
      fetch('/api/registro', {method:'POST', headers:{'Content-Type':'application/json'},
        credentials:'same-origin',
        body: JSON.stringify({codigo:'__CODIGO__', genero:'__GENERO__', rango_etario:'31-40', ciudad:'Quito',
          consentimiento:true, texto_consentimiento:'qa-conjunto'})})
        .then(r => r.status).then(() => location.reload());
    """.replace('__CODIGO__', codigo).replace('__GENERO__', genero))
    await asyncio.sleep(4.0)

    armario_antes = await evaluar(ws, "fetch('/api/armario').then(r=>r.json())", esperar=True) or {}
    antes = len(armario_antes.get('prendas', []))
    if armario_antes.get('error'):
        print("AVISO armario:", armario_antes.get('error'), armario_antes.get('codigo'))

    await evaluar(ws, "location.hash='#/alta'")
    await asyncio.sleep(2.0)
    await evaluar(ws, "document.getElementById('modo-conjunto').click()")
    await asyncio.sleep(0.4)

    raiz = (await cdp(ws, "DOM.getDocument", depth=1))["root"]["nodeId"]
    nodo = (await cdp(ws, "DOM.querySelector", nodeId=raiz, selector="input#archivo"))["nodeId"]
    await cdp(ws, "DOM.setFileInputFiles", nodeId=nodo, files=[str(foto)])
    await evaluar(ws, "document.querySelector('#archivo').dispatchEvent(new Event('change',{bubbles:true}))")

    detectadas = 0
    for _ in range(45):
        await asyncio.sleep(1)
        detectadas = await evaluar(ws, "document.querySelectorAll('.conjunto-item').length") or 0
        if detectadas:
            break
    lista = await evaluar(ws, "Array.from(document.querySelectorAll('.conjunto-datos strong')).map(e=>e.textContent)") or []
    mini_dom = await evaluar(ws, "document.querySelectorAll('img.conjunto-mini').length") or 0
    print("prendas detectadas:", detectadas, "· miniaturas recortadas en la lista:", mini_dom)
    print("lista:", " · ".join(lista))

    await evaluar(ws, "document.querySelector('.lista-conjunto')?.scrollIntoView({block:'center'})")
    await asyncio.sleep(0.6)
    r = await cdp(ws, "Page.captureScreenshot", format="png")
    destino = Path(salida)
    destino.parent.mkdir(parents=True, exist_ok=True)
    destino.write_bytes(base64.b64decode(r["data"]))
    print("->", destino)

    if detectadas:
        await evaluar(ws, "document.getElementById('btn-guardar-conjunto').click()")
        # REQ-01 + REQ-08: el guardado primero quita el fondo de cada prenda (~1,5 s por
        # prenda) y recién después llama a la API. Un tiempo fijo daba falso negativo: se
        # leía el armario antes de que el guardado llegara y el navegador se cerraba en
        # medio. Se espera a que la vista navegue al armario o a que el botón vuelva a
        # estar habilitado (error).
        for _ in range(120):
            await asyncio.sleep(1)
            listo = await evaluar(ws, """
              (() => {
                const b = document.getElementById('btn-guardar-conjunto');
                return !b || location.hash.includes('armario') || b.disabled === false;
              })()
            """)
            if listo:
                break
        aviso = await evaluar(ws, "document.getElementById('aviso')?.textContent") or ''
        if aviso:
            print("aviso:", aviso)
        await asyncio.sleep(1.0)

    despues = await evaluar(ws, "fetch('/api/armario').then(r=>r.json()).then(d=>d.prendas)", esperar=True) or []
    del_conjunto = [p for p in despues if p.get("origen") == "conjunto"]
    con_mini = [p for p in del_conjunto if p.get("miniatura")]
    print(f"armario: {antes} prendas antes · {len(despues)} después · {len(del_conjunto)} con origen 'conjunto'")
    print(f"miniaturas guardadas: {len(con_mini)}/{len(del_conjunto)}")
    for p in del_conjunto:
        print("  +", p["subcategoria"], p["color_primario"], "conf", p.get("confianza"),
              "· mini", "sí" if p.get("miniatura") else "NO")

    # limpieza: se borran las que creó esta prueba
    await evaluar(ws, f"""
      Promise.all({json.dumps([p['id'] for p in del_conjunto])}.map(id =>
        fetch('/api/prenda/' + id, {{method:'DELETE', credentials:'same-origin'}})));
    """, esperar=True)

    ok = (detectadas >= 2 and len(del_conjunto) == detectadas and antes + detectadas == len(despues)
          and len(con_mini) == detectadas)
    print("\nalta de conjunto:", "CUMPLE" if ok else "NO CUMPLE")
    return 0 if ok else 1


async def main():
    args = sys.argv[1:]
    codigo = args[args.index('--codigo') + 1] if '--codigo' in args else 'DEMOM1'
    genero = args[args.index('--genero') + 1] if '--genero' in args else ('F' if codigo == 'DEMOF1' else 'M')
    posicionales, saltar = [], False
    for i, a in enumerate(args):
        if saltar:
            saltar = False
            continue
        if a in ('--codigo', '--genero'):
            saltar = True
            continue
        posicionales.append(a)
    base = posicionales[0] if len(posicionales) > 0 else "http://127.0.0.1:8791"
    foto = Path(posicionales[1]) if len(posicionales) > 1 else FOTO
    salida = posicionales[2] if len(posicionales) > 2 else "bench/out/qa/conjunto.png"
    if not foto.exists():
        print("falta la foto:", foto)
        return 2
    # Sin servidor no tiene sentido arrancar Chrome: se dice qué falta.
    # Un HTTPError (403 del borde con el User-Agent de script) significa que el
    # servidor está; lo que se busca es descartar "no hay nadie escuchando".
    pedido = urllib.request.Request(base + "/api/salud", headers={"User-Agent": "MkCloset-bench/0.1"})
    try:
        urllib.request.urlopen(pedido, timeout=5).read()
    except urllib.error.HTTPError:
        pass
    except Exception:
        print(f"no hay servidor en {base}.\n"
              f"Pasá la base como argumento: py bench/conjunto.py https://mkcloset.santyvv1993.workers.dev")
        return 2
    perfil = tempfile.mkdtemp(prefix="mkcloset-conjunto-")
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
            return await principal(ws, base, foto, salida, codigo, genero)
    finally:
        proc.terminate()


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
