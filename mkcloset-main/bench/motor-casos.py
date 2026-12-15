"""Prueba local del motor: los dos escenarios del reporte de Michael del 3-dic.

A: armario todo deportivo + ocasión Formal  -> tiene que EXPLICAR por formalidad, no decir
   «falta una prenda de arriba» a secas.
B: las seis prendas reales de Michael       -> Formal/cálido y Casual/templado tienen que
   devolver combinación (antes daban 0).

Uso: py bench/motor-casos.py [http://127.0.0.1:8791]
"""
import json
import sys
import urllib.error
import urllib.request

BASE = (sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8791").rstrip("/")


def cliente():
    cookie = {}

    def pedir(ruta, cuerpo=None, metodo=None):
        cab = {}
        datos = None
        if cuerpo is not None:
            datos = json.dumps(cuerpo).encode()
            cab["Content-Type"] = "application/json"
        if cookie.get("mk_sid"):
            cab["Cookie"] = f"mk_sid={cookie['mk_sid']}"
        req = urllib.request.Request(BASE + ruta, data=datos, headers=cab,
                                     method=metodo or ("POST" if datos else "GET"))
        try:
            with urllib.request.urlopen(req, timeout=120) as r:
                for sc in r.headers.get_all("Set-Cookie") or []:
                    if sc.startswith("mk_sid="):
                        cookie["mk_sid"] = sc.split(";")[0].split("=", 1)[1]
                return r.status, json.loads(r.read() or b"{}")
        except urllib.error.HTTPError as e:
            return e.code, json.loads(e.read() or b"{}")

    return pedir


fallos = []
comprobaciones = 0


def chequear(nombre, cond, detalle=""):
    global comprobaciones
    comprobaciones += 1
    print(f"{'ok  ' if cond else 'FALLA'} {nombre}{' · ' + detalle if detalle else ''}")
    if not cond:
        fallos.append(nombre)


def servir(codigo, genero):
    pedir = cliente()
    c, r = pedir("/api/registro", {"codigo": codigo, "genero": genero, "rango_etario": "31-40",
                                   "ciudad": "Quito", "consentimiento": True})
    assert c == 200, (c, r)
    return pedir


print("=== A: armario deportivo + ocasión Formal (mensaje nuevo) ===")
pedir = servir("PRUEBA1", "F")
c, r = pedir("/api/outfit", {"ocasion": "formal", "clima": "calido"})
print(json.dumps(r, ensure_ascii=False, indent=1)[:700])
chequear("A responde 200", c == 200)
chequear("A estado sin_combinaciones", r.get("estado") == "sin_combinaciones")
m = r.get("mensaje", "")
chequear("A el mensaje nombra la formalidad del armario", "formalidad" in m and "deportiva" in m, m)
chequear("A el mensaje dice qué pide la ocasión", "4 a 5" in m, m)
chequear("A no dice el viejo «ninguna prenda del armario entra»", "ninguna prenda del armario entra" not in m, m)

print("\n=== B: las seis prendas de Michael ===")
pedir = servir("PRUEBA2", "F")
for ocasion, clima in (("formal", "calido"), ("casual", "templado"), ("casual", "frio"), ("laboral", "templado")):
    c, r = pedir("/api/outfit", {"ocasion": ocasion, "clima": clima})
    estado = r.get("estado") or r.get("origen")
    piezas = [p["subcategoria"] for p in r.get("prendas", [])]
    print(f"  {ocasion:8s}/{clima:9s} {c} {estado:20s} {piezas} relajado={r.get('relajado')} revisadas={r.get('generadas')}")
    chequear(f"B {ocasion}/{clima} devuelve conjunto", c == 200 and bool(r.get("prendas")))

print("\n=== C: «otra opción» sobre el armario de Michael (no repite) ===")
c, r = pedir("/api/outfit/otra?ocasion=casual&clima=templado&saltar=1")
print(f"  {c} indice={r.get('indice')}/{r.get('total')} {[p['subcategoria'] for p in r.get('prendas', [])]}")
chequear("C hay al menos dos alternativas distintas", (r.get("total") or 0) >= 2, f"total={r.get('total')}")

print(f"\n{comprobaciones - len(fallos)}/{comprobaciones} comprobaciones correctas")
sys.exit(0 if not fallos else 1)
