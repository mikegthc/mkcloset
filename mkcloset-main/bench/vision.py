"""Prueba el prompt de vision contra el banco de 25 imagenes del catalogo.

Uso:  py bench/vision.py [--modelo gemini-3.1-flash-lite] [--resolucion high] [--limite N]
      py bench/vision.py --img banco-pruebas/img-cegado --catalogo banco-pruebas/datos/catalogo-cegado.json
Salida: tabla por imagen + aciertos de categoria / subcategoria / color y JSON en bench/out/vision-<modelo>-<res>-.json
"""
import base64
import json
import os
import sys
import time
import urllib.request
from pathlib import Path

AQUI = Path(__file__).resolve().parent
APP = AQUI.parent
RAIZ = APP.parent
IMG = RAIZ / "banco-pruebas" / "img"
CAT = RAIZ / "banco-pruebas" / "datos" / "catalogo.json"
PROMPTS = APP / "src" / "prompts.json"
SALIDA = AQUI / "out"
API = "https://generativelanguage.googleapis.com/v1beta/models/{modelo}:generateContent"


def clave():
    if os.environ.get("GEMINI_API_KEY"):
        return os.environ["GEMINI_API_KEY"]
    env = Path("D:/hermes/hermes-data/.env")
    for linea in env.read_text(encoding="utf-8", errors="ignore").splitlines():
        if linea.startswith("GOOGLE_API_KEY="):
            return linea.split("=", 1)[1].strip().strip('"').strip("'")
    raise SystemExit("falta GEMINI_API_KEY o GOOGLE_API_KEY en D:/hermes/hermes-data/.env")


def pedir(modelo, resolucion, img_b64, prompt, schema, k):
    cuerpo = {
        "contents": [{
            "role": "user",
            "parts": [
                {"text": prompt},
                {"inlineData": {"mimeType": "image/jpeg", "data": img_b64}},
            ],
        }],
        "generationConfig": {
            "temperature": 0.2,
            "responseMimeType": "application/json",
            "responseSchema": schema,
            "mediaResolution": f"MEDIA_RESOLUTION_{resolucion.upper()}",
            "thinkingConfig": {"thinkingBudget": 0},
        },
    }
    datos = json.dumps(cuerpo).encode()
    req = urllib.request.Request(
        API.format(modelo=modelo) + f"?key={k}",
        data=datos,
        headers={"Content-Type": "application/json"},
    )
    with urllib.request.urlopen(req, timeout=120) as r:
        return json.load(r)


def main():
    modelo = "gemini-3.1-flash-lite"
    resolucion = "high"
    limite = 99
    global IMG, CAT
    args = sys.argv[1:]
    for i, a in enumerate(args):
        if a == "--modelo":
            modelo = args[i + 1]
        elif a == "--resolucion":
            resolucion = args[i + 1]
        elif a == "--limite":
            limite = int(args[i + 1])
        elif a == "--img":
            IMG = (RAIZ / args[i + 1]).resolve()
        elif a == "--catalogo":
            CAT = (RAIZ / args[i + 1]).resolve()

    prompts = json.loads(PROMPTS.read_text(encoding="utf-8"))
    catalogo = json.loads(CAT.read_text(encoding="utf-8"))
    k = clave()
    SALIDA.mkdir(exist_ok=True)

    filas = []
    for nombre in sorted(catalogo)[:limite]:
        foto = IMG / nombre
        b64 = base64.b64encode(foto.read_bytes()).decode()
        t0 = time.time()
        try:
            r = pedir(modelo, resolucion, b64, prompts["vision"], prompts["visionSchema"], k)
            ms = int((time.time() - t0) * 1000)
            texto = r["candidates"][0]["content"]["parts"][0]["text"]
            det = json.loads(texto)
            uso = r.get("usageMetadata", {})
            fila = {
                "img": nombre,
                "ms": ms,
                "tokens_in": uso.get("promptTokenCount"),
                "tokens_out": uso.get("candidatesTokenCount"),
                "visto": det,
                "esperado": catalogo[nombre],
            }
            fila["ok_categoria"] = det.get("categoria") == catalogo[nombre].get("categoria")
            fila["ok_subcategoria"] = det.get("subcategoria") == catalogo[nombre].get("subcategoria")
            fila["ok_color"] = det.get("color_primario") == catalogo[nombre].get("color")
            filas.append(fila)
            m = "OK " if fila["ok_subcategoria"] else "X  "
            print(f"{m}{nombre} esperado={catalogo[nombre].get('subcategoria')}/{catalogo[nombre].get('color')}/{catalogo[nombre].get('genero')} "
                  f"visto={det.get('subcategoria')}/{det.get('color_primario')}/{det.get('genero')} "
                  f"conf={det.get('confianza')} {ms}ms tok={fila['tokens_in']}+{fila['tokens_out']}")
        except Exception as e:  # noqa: BLE001
            print(f"ERR {nombre}: {e}")
            filas.append({"img": nombre, "error": str(e)})

    validas = [f for f in filas if "error" not in f]
    n = len(validas) or 1
    resumen = {
        "modelo": modelo,
        "resolucion": resolucion,
        "n": len(validas),
        "categoria": sum(f["ok_categoria"] for f in validas) / n,
        "subcategoria": sum(f["ok_subcategoria"] for f in validas) / n,
        "color": sum(f["ok_color"] for f in validas) / n,
        "ms_mediana": sorted(f["ms"] for f in validas)[len(validas) // 2] if validas else None,
        "tokens_in_medio": sum(f.get("tokens_in") or 0 for f in validas) / n,
        "filas": filas,
    }
    destino = SALIDA / f"vision-{modelo}-{resolucion}.json"
    destino.write_text(json.dumps(resumen, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"\n== {modelo} res={resolucion} n={resumen['n']}")
    print(f"   categoria {resumen['categoria']:.0%} · subcategoria {resumen['subcategoria']:.0%} · color {resumen['color']:.0%}")
    print(f"   latencia mediana {resumen['ms_mediana']} ms · tokens entrada medio {resumen['tokens_in_medio']:.0f}")
    print(f"   -> {destino}")


if __name__ == "__main__":
    main()
