"""Verifica la segunda tanda de ajustes del 30-nov (REQ-02, 10, 11, 12, 13, 15, 16, 18).

Uso: py bench/ajustes-30nov-b.py [base]
El borrado de cuenta (REQ-11) se prueba sobre el código PRUEBA01, que se crea desde la
consulta de administración; nunca sobre los códigos de los validadores ni los de demo.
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
FOTO = RAIZ / "banco-pruebas" / "img" / "IMG_006.jpg"
FOTO2 = RAIZ / "banco-pruebas" / "img" / "IMG_015.jpg"

fallos = []
comprobaciones = 0


def chequear(nombre, cond, detalle=""):
    global comprobaciones
    comprobaciones += 1
    print(("OK  " if cond else "FALLA ") + nombre + (f" — {detalle}" if detalle else ""))
    if not cond:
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
            try:
                return e.code, json.loads(e.read().decode("utf-8", "ignore"))
            except Exception:
                return e.code, {}

    def bajar(self, ruta):
        req = urllib.request.Request(BASE + ruta, headers={"User-Agent": "Mozilla/5.0 MkCloset-bench"})
        return urllib.request.urlopen(req, timeout=60).read().decode("utf-8", "ignore")


def registrar(c, codigo, genero):
    return c.pedir("/api/registro", {
        "codigo": codigo, "genero": genero, "rango_etario": "25-30", "ciudad": "Quito",
        "consentimiento": True, "texto_consentimiento": "verificacion 30-nov b",
    })


print(f"== {BASE}")

# ---------- REQ-16: sin voseo en lo que ve el usuario ----------
# Sin distinguir mayúsculas: la primera pasada se escapó un «Entrá» al principio de
# una frase porque la lista solo tenía la forma en minúscula.
VOSEO = re.compile(
    r"\b(probá|encuadrá|volvé|tocá|armá|elegí|subí|revisá|empezá|entrá|completá|podés|tenés|"
    r"querés|sabés|hacé|mirá|fijate|agregá|borrá|guardá|poné|andá|esperá|usá|dejá|buscá|escribí|"
    r"decime|contame|devolvé|catalogá|decilo|recibís|tomá|sacá|cambiá|corregí|marcá|desmarcá|"
    r"seleccioná|confirmá|cerrá|abrí|apretá|cargá|bajá|arrastrá)\b",
    re.I)
c = Cliente()
vistos = []
for ruta in ("/vistas/alta.js", "/vistas/armario.js", "/vistas/outfit.js", "/vistas/registro.js",
             "/vistas/cuenta.js", "/app.js", "/index.html"):
    hallados = re.findall(VOSEO, c.bajar(ruta))
    if hallados:
        vistos += [(ruta, h) for h in hallados]
chequear("REQ-16 sin formas voseantes en las vistas", not vistos, str(vistos[:5]))

# ---------- sesión demo ----------
estado, _ = registrar(c, "DEMOF1", "F")
chequear("sesión de demostración", estado == 200, str(estado))

# ---------- REQ-02: forzar regeneración ----------
estado, a = c.pedir("/api/outfit", {"ocasion": "casual", "clima": "templado"})
estado2, b = c.pedir("/api/outfit", {"ocasion": "casual", "clima": "templado"})
chequear("REQ-02 la segunda consulta normal viene de la caché", b.get("origen") == "cache", b.get("origen"))
estado3, d = c.pedir("/api/outfit", {"ocasion": "casual", "clima": "templado", "forzar": True})
chequear("REQ-02 con forzar no se reutiliza la caché", d.get("origen") != "cache", d.get("origen"))
chequear("REQ-02 forzar devuelve una justificación nueva", bool(d.get("justificacion")))

# ---------- REQ-18: «te falta» enriquecido ----------
_, vacio = c.pedir("/api/outfit", {"ocasion": "formal", "clima": "frio"})
sug = vacio.get("sugerencias") or []
chequear("REQ-18 la respuesta trae sugerencias", isinstance(sug, list))
if sug:
    print("   ejemplo:", sug[0].get("texto"))
    chequear("REQ-18 la sugerencia dice pieza, color y formalidad",
             bool(sug[0].get("pieza")) and bool(sug[0].get("color")) and bool(sug[0].get("formalidad")))

# ---------- REQ-12 y REQ-13/15: armario ----------
_, arm = c.pedir("/api/armario")
chequear("REQ-12 el armario devuelve conteo por categoría", isinstance(arm.get("conteo"), dict), str(arm.get("conteo")))
js = c.bajar("/vistas/armario.js")
chequear("REQ-12 hay chips de filtro con contador", 'class="ficha filtro"' in js)
chequear("REQ-12 hay buscador combinable", 'id="buscar"' in js)
chequear("REQ-13 la ficha usa palabras y no el número", "formalidadTexto(p.formalidad)" in js)
chequear("REQ-15 la ficha tiene ayudas", "AYUDA.formalidad" in js and "AYUDA.estacion" in js)

# ---------- REQ-10: carga múltiple ----------
alta = c.bajar("/vistas/alta.js")
chequear("REQ-10 el selector acepta varias fotos", "multiple hidden" in alta)
chequear("REQ-10 hay botón «Elegir varias»", 'id="btn-varias"' in alta)
chequear("REQ-10 hay guardado en lote", "btn-guardar-varias" in alta)

# ---------- REQ-11: Mi Cuenta y borrado total ----------
# el código de prueba se crea con el endpoint de administración (clave en .dev.vars) para
# que la prueba no dependa de filas sembradas a mano; el borrado se lleva la cuenta entera.
SECRETO = ""
env_dev = APP / ".dev.vars"
if env_dev.exists():
    for linea in env_dev.read_text(encoding="utf-8", errors="ignore").splitlines():
        if linea.startswith("SECRET="):
            SECRETO = linea.split("=", 1)[1].strip().strip('"').strip("'")

nuevo_codigo = None
if SECRETO:
    estado, cod = c.pedir("/api/codigo", {"clave_admin": SECRETO, "alias": "prueba borrado", "genero": "F"})
    if estado == 200:
        nuevo_codigo = cod.get("codigo")

c2 = Cliente()
estado, _ = registrar(c2, nuevo_codigo or "PRUEBA01", "F")
chequear("REQ-11 la cuenta de prueba se puede registrar", estado == 200, f"{nuevo_codigo} {estado}")

# dos prendas para tener algo que borrar
for foto in (FOTO, FOTO2):
    img = base64.b64encode(foto.read_bytes()).decode()
    estado, det = c2.pedir("/api/prenda/detectar", {"imagen": img, "mime": "image/jpeg"})
    if estado == 200:
        c2.pedir("/api/prenda", {"id": det["id"], "deteccion": det["deteccion"], "campos_editados": [], "ms_cliente": 2500})

_, k = c2.pedir("/api/cuenta")
chequear("REQ-11 la cuenta muestra lo que se guardó", k.get("prendas", 0) >= 2, str(k.get("prendas")))
estado, r = c2.pedir("/api/cuenta", {"confirmar": "no"}, metodo="DELETE")
chequear("REQ-11 borrar sin escribir BORRAR se rechaza", estado == 400, str(estado))
estado, r = c2.pedir("/api/cuenta", {"confirmar": "BORRAR"}, metodo="DELETE")
chequear("REQ-11 el borrado responde 200", estado == 200, str(estado))
print("   borrado:", r.get("borrado"))
chequear("REQ-11 se borró la cuenta y sus prendas",
         (r.get("borrado") or {}).get("usuario") == 1 and (r.get("borrado") or {}).get("prenda", 0) >= 2,
         str(r.get("borrado")))
_, arm2 = c2.pedir("/api/armario")
chequear("REQ-11 después del borrado la sesión ya no sirve", "prendas" not in arm2, str(arm2)[:80])

print()
print(f"{comprobaciones - len(fallos)}/{comprobaciones} comprobaciones correctas")
print("FALLOS:", len(fallos))
for f in fallos:
    print(" -", f)
sys.exit(1 if fallos else 0)
