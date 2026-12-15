"""Prueba de humo end-to-end contra el Worker (local o remoto).

Uso: py bench/humo.py [http://127.0.0.1:8791] [--foto ruta.jpg]
Recorre: registro -> armario -> alta con foto -> outfit -> otra opción -> borrar prenda.
"""
import base64
import json
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

APP = Path(__file__).resolve().parent.parent
RAIZ = APP.parent


def cliente(base):
    cookie = {}

    def pedir(ruta, cuerpo=None, metodo=None):
        url = base + ruta
        datos = None
        cabeceras = {'Accept': 'application/json', 'User-Agent': 'MkCloset-bench/0.1'}
        if cuerpo is not None:
            datos = json.dumps(cuerpo).encode()
            cabeceras['Content-Type'] = 'application/json'
        if cookie.get('mk_sid'):
            cabeceras['Cookie'] = f"mk_sid={cookie['mk_sid']}"
        req = urllib.request.Request(url, data=datos, headers=cabeceras, method=metodo or ('POST' if datos else 'GET'))
        try:
            with urllib.request.urlopen(req, timeout=120) as r:
                for sc in r.headers.get_all('Set-Cookie') or []:
                    if sc.startswith('mk_sid='):
                        cookie['mk_sid'] = sc.split(';')[0].split('=', 1)[1]
                return r.status, json.loads(r.read() or b'{}')
        except urllib.error.HTTPError as e:
            return e.code, json.loads(e.read() or b'{}')

    return pedir


def main():
    base = sys.argv[1] if len(sys.argv) > 1 and sys.argv[1].startswith('http') else 'http://127.0.0.1:8791'
    foto = Path(sys.argv[sys.argv.index('--foto') + 1]) if '--foto' in sys.argv else RAIZ / 'banco-pruebas' / 'img' / 'IMG_001.jpg'
    pedir = cliente(base)
    ok = []

    c, r = pedir('/api/salud')
    print(f"salud                {c} {r}")
    ok.append(c == 200)

    c, r = pedir('/api/registro', {'codigo': 'DEMOM1', 'genero': 'M', 'rango_etario': '31-40',
                                   'ciudad': 'Quito', 'consentimiento': True})
    print(f"registro             {c} {r.get('alias') or r}")
    ok.append(c == 200)

    c, r = pedir('/api/yo')
    print(f"yo                   {c} registrado={r.get('registrado')} genero={r.get('perfil', {}).get('genero')}")
    ok.append(c == 200 and r.get('registrado'))

    c, r = pedir('/api/armario')
    print(f"armario sembrado     {c} prendas={len(r.get('prendas', []))} conteo={r.get('conteo')}")
    ok.append(c == 200 and len(r.get('prendas', [])) >= 8)

    t0 = time.time()
    c, r = pedir('/api/outfit', {'ocasion': 'laboral', 'clima': 'templado'})
    ms = int((time.time() - t0) * 1000)
    if c == 200:
        prendas = [f"{p['subcategoria']}/{p.get('color_primario') or p.get('color_primario')}.../{p['formalidad']}" for p in r.get('prendas', [])]
        print(f"outfit laboral       {c} {ms} ms origen={r.get('origen')} prendas={[p['subcategoria'] for p in r.get('prendas', [])]}")
        print(f"   justificación: {r.get('justificacion')}")
        print(f"   falta: {r.get('falta')} desglose={[d['criterio'] for d in r.get('desglose', [])]}")
    else:
        print(f"outfit laboral       {c} {r}")
    ok.append(c == 200 and bool(r.get('prendas')))

    c, r = pedir('/api/outfit', {'ocasion': 'laboral', 'clima': 'templado'})
    print(f"outfit repetido      {c} origen={r.get('origen')} (se espera cache)")
    ok.append(c == 200 and r.get('origen') == 'cache')

    c, r = pedir('/api/outfit/otra?ocasion=laboral&clima=templado&saltar=1')
    print(f"otra opción          {c} indice={r.get('indice')}/{r.get('total')} origen={r.get('origen')}")
    ok.append(c == 200 and bool(r.get('prendas')))

    for o in ('casual', 'formal'):
        for cl in ('calido', 'templado', 'frio'):
            c, r = pedir('/api/outfit', {'ocasion': o, 'clima': cl})
            est = r.get('estado') or r.get('origen')
            print(f"  {o:8s}/{cl:9s}  {c} {est} {[p['subcategoria'] for p in r.get('prendas', [])]}")
            ok.append(c == 200)

    if foto.exists():
        t0 = time.time()
        c, r = pedir('/api/prenda', {'imagen': base64.b64encode(foto.read_bytes()).decode(),
                                     'mime': 'image/jpeg', 'miniatura': None})
        ms = int((time.time() - t0) * 1000)
        if c == 200:
            p = r['prenda']
            print(f"alta de prenda       {c} {ms} ms -> {p['subcategoria']}/{p['color_primario']}/{p['genero']} conf={p['confianza']}")
            ok.append(True)
            c2, r2 = pedir(f"/api/prenda/{p['id']}", metodo='DELETE')
            print(f"borrar prenda        {c2} {r2}")
            ok.append(c2 == 200 and r2.get('borradas') == 1)
        else:
            print(f"alta de prenda       {c} {r}")
            ok.append(False)

    print(f"\n{sum(ok)}/{len(ok)} comprobaciones correctas")
    return 0 if all(ok) else 1


if __name__ == '__main__':
    sys.exit(main())
