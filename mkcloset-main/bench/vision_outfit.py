"""Experimento: sacar TODAS las prendas de una foto de persona (no una sola).

El prompt de visión de la app (`src/prompts.json`) devuelve UNA prenda: la que
ocupa más superficie. Este banco prueba la variante que devuelve la lista
completa del outfit, para decidir si conviene un segundo prompt en la app.

Uso:  py bench/vision_outfit.py [--img banco-pruebas/img-personas] [--limite N]
Salida: tabla por imagen (cuántas prendas y cuáles) + JSON en bench/out/outfit-<modelo>.json
"""
import base64
import json
import sys
import time
import urllib.request

from vision import APP, AQUI, RAIZ, clave, pedir

IMG = RAIZ / "banco-pruebas" / "img-personas"
SALIDA = AQUI / "out"

PROMPT = """Sos un asistente que cataloga las prendas de un outfit para un armario digital.
Recibís UNA foto de una persona (o de un outfit completo) y devolvés SOLO un objeto JSON.

Devolvés la lista de prendas VISIBLES del conjunto: la de arriba, la de abajo, el abrigo
y el calzado, hasta cinco. No repitas la misma prenda dos veces.

Para cada prenda, los mismos campos del catálogo:
- categoria: superior, inferior, completo, calzado o abrigo
- subcategoria: camisa, blusa, camiseta, sueter, polera, pantalon, jeans, falda, short,
  vestido, enterizo, zapato, zapatilla, bota, sandalia, chaqueta, abrigo, blazer, saco
- genero de la prenda: M, F o unisex (no el de quien la usa)
- color_primario, de esta lista: negro, blanco, gris, beige, marino, azul, celeste, verde,
  oliva, rojo, vino, rosa, morado, amarillo, naranja, marron
- patron: liso, rayas, cuadros, floral, geometrico, animal, textura
- confianza de 0 a 1

REGLAS:
1. Si una prenda no se ve (por ejemplo el calzado está fuera del cuadro), no la inventes.
2. Si la prenda de arriba y la de abajo son la misma pieza (vestido, enterizo), devolvé
   UNA sola con categoria "completo".
3. Si no se ve ninguna prenda, devolvé {"prendas": []}.
4. No describas a la persona, ni el cuerpo, ni el entorno.

FORMATO: {"prendas":[{"categoria":"","subcategoria":"","genero":"","color_primario":"","patron":"","confianza":0.0}]}"""

SCHEMA = {
    "type": "OBJECT",
    "properties": {
        "prendas": {
            "type": "ARRAY",
            "items": {
                "type": "OBJECT",
                "properties": {
                    "categoria": {"type": "STRING", "enum": ["superior", "inferior", "completo", "calzado", "abrigo"]},
                    "subcategoria": {"type": "STRING", "enum": ["camisa", "blusa", "camiseta", "sueter", "polera", "pantalon", "jeans", "falda", "short", "vestido", "enterizo", "zapato", "zapatilla", "bota", "sandalia", "chaqueta", "abrigo", "blazer", "saco"]},
                    "genero": {"type": "STRING", "enum": ["M", "F", "unisex"]},
                    "color_primario": {"type": "STRING", "enum": ["negro", "blanco", "gris", "beige", "marino", "azul", "celeste", "verde", "oliva", "rojo", "vino", "rosa", "morado", "amarillo", "naranja", "marron"]},
                    "patron": {"type": "STRING", "enum": ["liso", "rayas", "cuadros", "floral", "geometrico", "animal", "textura"]},
                    "confianza": {"type": "NUMBER"},
                },
                "required": ["categoria", "subcategoria", "genero", "color_primario", "patron", "confianza"],
            },
        }
    },
    "required": ["prendas"],
}


def main():
    modelo = "gemini-3.1-flash-lite"
    limite = 99
    args = sys.argv[1:]
    global IMG
    for i, a in enumerate(args):
        if a == "--modelo":
            modelo = args[i + 1]
        elif a == "--limite":
            limite = int(args[i + 1])
        elif a == "--img":
            IMG = (RAIZ / args[i + 1]).resolve()

    k = clave()
    SALIDA.mkdir(exist_ok=True)
    fotos = sorted(p for p in IMG.iterdir() if p.suffix.lower() in (".jpg", ".jpeg", ".png", ".webp"))[:limite]

    filas = []
    for foto in fotos:
        b64 = base64.b64encode(foto.read_bytes()).decode()
        t0 = time.time()
        try:
            r = pedir(modelo, "high", b64, PROMPT, SCHEMA, k)
            ms = int((time.time() - t0) * 1000)
            det = json.loads(r["candidates"][0]["content"]["parts"][0]["text"])
            prendas = det.get("prendas", [])
            uso = r.get("usageMetadata", {})
            filas.append({"img": foto.name, "ms": ms, "tokens_in": uso.get("promptTokenCount"),
                          "tokens_out": uso.get("candidatesTokenCount"), "prendas": prendas})
            print("%s  %d prendas  %s" % (
                foto.name, len(prendas),
                " · ".join("%s/%s" % (p.get("subcategoria"), p.get("color_primario")) for p in prendas)))
        except Exception as e:  # noqa: BLE001
            print("ERR %s: %s" % (foto.name, e))
            filas.append({"img": foto.name, "error": str(e)})

    validas = [f for f in filas if "error" not in f]
    n = len(validas) or 1
    cuenta = [len(f["prendas"]) for f in validas]
    resumen = {
        "modelo": modelo,
        "n": len(validas),
        "prendas_por_foto_medio": sum(cuenta) / n,
        "fotos_con_3_o_mas": sum(1 for c in cuenta if c >= 3),
        "fotos_con_0": sum(1 for c in cuenta if c == 0),
        "ms_mediana": sorted(f["ms"] for f in validas)[len(validas) // 2] if validas else None,
        "tokens_out_medio": sum(f.get("tokens_out") or 0 for f in validas) / n,
        "filas": filas,
    }
    destino = SALIDA / ("outfit-%s.json" % modelo)
    destino.write_text(json.dumps(resumen, ensure_ascii=False, indent=2), encoding="utf-8")
    print("\n== %s  n=%d" % (modelo, resumen["n"]))
    print("   prendas por foto: %.2f · con 3 o más: %d · con 0: %d"
          % (resumen["prendas_por_foto_medio"], resumen["fotos_con_3_o_mas"], resumen["fotos_con_0"]))
    print("   latencia mediana %s ms · tokens de salida medio %.0f" % (resumen["ms_mediana"], resumen["tokens_out_medio"]))
    print("   -> %s" % destino)


if __name__ == "__main__":
    main()
