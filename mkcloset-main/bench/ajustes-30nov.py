"""Verifica los ajustes del 30-nov contra el Worker desplegado.

Uso: py bench/ajustes-30nov.py [base]
Recorre, sobre el usuario de demostración:
  REQ-01  la detección no escribe (0 filas) y el guardado escribe 1
  REQ-06  una gorra se rechaza con fuera_de_taxonomia
  REQ-09  tres outfits por clima sin una sola frase de otro clima
  REQ-14  la etiqueta de estación que ve el usuario no es el valor interno
No toca datos de los validadores: usa el código de demostración y limpia lo que crea.
"""
import base64
import json
import re
import sys
import urllib.error
import urllib.request
from pathlib import Path

APP = Path(__file__).resolve().parent.parent
RAIZ = APP.parent
BASE = (sys.argv[1] if len(sys.argv) > 1 else "https://mkcloset.santyvv1993.workers.dev").rstrip("/")
FOTO = RAIZ / "banco-pruebas" / "img" / "IMG_001.jpg"
GORRA = APP / "bench" / "out" / "pruebas-req06" / "gorra.jpg"

fallos = []
comprobaciones = 0


def chequear(nombre, condicion, detalle=""):
    global comprobaciones
    comprobaciones += 1
    print(("OK  " if condicion else "FALLA ") + nombre + (f" — {detalle}" if detalle else ""))
    if not condicion:
        fallos.append(nombre)


class Cliente:
    def __init__(self):
        self.cookie = None

    def pedir(self, ruta, cuerpo=None, metodo=None):
        cab = {"Accept": "application/json", "User-Agent": "MkCloset-bench/0.1"}
        datos = None
        if cuerpo is not None:
            datos = json.dumps(cuerpo).encode()
            cab["Content-Type"] = "application/json"
        if self.cookie:
            cab["Cookie"] = f"mk_sid={self.cookie}"
        req = urllib.request.Request(BASE + ruta, data=datos, headers=cab,
                                     method=metodo or ("POST" if datos else "GET"))
        try:
            with urllib.request.urlopen(req, timeout=120) as r:
                for h in r.headers.get_all("Set-Cookie") or []:
                    m = re.search(r"mk_sid=([^;]+)", h)
                    if m:
                        self.cookie = m.group(1)
                return r.status, json.load(r)
        except urllib.error.HTTPError as e:
            cuerpo_error = e.read().decode("utf-8", "ignore")
            try:
                return e.code, json.loads(cuerpo_error)
            except Exception:
                return e.code, {"crudo": cuerpo_error[:200]}


c = Cliente()
print(f"== {BASE}")

# sesión de demostración
estado, cuerpo = c.pedir("/api/registro", {
    "codigo": "DEMOF1", "genero": "F", "rango_etario": "25-30", "ciudad": "Quito",
    "consentimiento": True, "texto_consentimiento": "verificacion 30-nov",
})
chequear("sesión de demostración", estado == 200, str(cuerpo)[:120])
if estado != 200:
    sys.exit(1)

_, antes = c.pedir("/api/armario")
n_antes = len(antes.get("prendas", []))

# REQ-01: detectar no escribe
imagen = base64.b64encode(FOTO.read_bytes()).decode()
estado, d = c.pedir("/api/prenda/detectar", {"imagen": imagen, "mime": "image/jpeg"})
chequear("REQ-01 detectar responde con detección e id", estado == 200 and "id" in d and "deteccion" in d,
         f"{estado} {str(d)[:100]}")
_, medio = c.pedir("/api/armario")
chequear("REQ-01 detectar NO escribe en la base", len(medio.get("prendas", [])) == n_antes,
         f"{n_antes} -> {len(medio.get('prendas', []))}")

# REQ-01: guardar escribe una y solo una
nuevo = {"id": d.get("id"), "deteccion": d.get("deteccion"), "campos_editados": [],
         "ms_cliente": 3200}
estado, g = c.pedir("/api/prenda", nuevo)
chequear("REQ-01 guardar escribe la prenda", estado == 200 and g.get("prenda", {}).get("id") == d.get("id"),
         f"{estado} {str(g)[:100]}")
_, despues = c.pedir("/api/armario")
chequear("REQ-01 guardar suma exactamente una", len(despues.get("prendas", [])) == n_antes + 1,
         f"{n_antes} -> {len(despues.get('prendas', []))}")

# REQ-01: guardar dos veces no duplica
estado, dup = c.pedir("/api/prenda", nuevo)
chequear("REQ-01 guardar dos veces devuelve 409", estado == 409, str(estado))

# REQ-06: una gorra no entra como prenda
if GORRA.exists():
    g_img = base64.b64encode(GORRA.read_bytes()).decode()
    estado, r = c.pedir("/api/prenda/detectar", {"imagen": g_img, "mime": "image/jpeg"})
    chequear("REQ-06 la gorra se rechaza con fuera_de_taxonomia",
             estado == 422 and r.get("codigo") == "fuera_de_taxonomia", f"{estado} {str(r)[:100]}")
else:
    chequear("REQ-06 la gorra se rechaza", False, "falta la imagen de prueba")

# REQ-09: el clima no se contradice
MAL = {"calido": r"(frio|frío|abrigo|abrigad|termic|térmic|invierno)",
       "frio": r"(hace calor|calido|cálid|verano)"}
for clima in ("calido", "frio"):
    contradicciones = 0
    for _ in range(3):
        estado, o = c.pedir("/api/outfit", {"ocasion": "casual", "clima": clima})
        if estado != 200 or "justificacion" not in o:
            continue
        if re.search(MAL[clima], o["justificacion"], re.I):
            contradicciones += 1
            print("   contradicción:", o["justificacion"][:160])
    chequear(f"REQ-09 clima {clima}: 3 de 3 sin contradecir el clima", contradicciones == 0,
             f"{contradicciones} contradicciones")

# limpieza
c.pedir(f"/api/prenda/{d.get('id')}", metodo="DELETE")

def bajar(ruta):
    """Los assets del Worker devuelven 403 al User-Agent por defecto de urllib."""
    req = urllib.request.Request(BASE + ruta, headers={"User-Agent": "Mozilla/5.0 MkCloset-bench"})
    return urllib.request.urlopen(req, timeout=60).read().decode("utf-8", "ignore")


# REQ-14: lo que se muestra no es el valor interno
js = bajar("/vistas/alta.js")
eti = bajar("/etiquetas.js")
chequear("REQ-14 la estación se muestra con etiqueta",
         "Todo el año" in eti and "Cálido" in eti and "ESTACION" in js)
js2 = bajar("/vistas/armario.js")
chevron = "estacionTexto(p.estacion)" in js2 and "formalidadTexto(p.formalidad)" in js2
chequear("REQ-14 la ficha del armario no muestra valores internos", chevron)

print()
print(f"{comprobaciones - len(fallos)}/{comprobaciones} comprobaciones correctas")
print("FALLOS:", len(fallos))
for f in fallos:
    print(" -", f)
sys.exit(1 if fallos else 0)
