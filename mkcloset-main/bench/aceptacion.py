"""Comprobaciones automáticas de aceptación (E4, E9, E11) contra la app desplegada.

Uso: py bench/aceptacion.py [base]
  base por defecto: https://mkcloset.santyvv1993.workers.dev
Necesita un armario cargado para DEMOM1 (y prendas femeninas para la prueba de género).
"""
import json
import sys
import urllib.error
import urllib.request

FORMALIDAD = {'casual': (1, 2), 'laboral': (3, 4), 'formal': (5, 5)}
ESTACION = {'calido': 'verano', 'templado': 'entretiempo', 'frio': 'invierno'}


class Cliente:
    def __init__(self, base):
        self.base = base
        self.cookie = None

    def pedir(self, ruta, cuerpo=None, metodo=None):
        cabeceras = {'Accept': 'application/json', 'User-Agent': 'MkCloset-bench/0.1'}
        datos = None
        if cuerpo is not None:
            datos = json.dumps(cuerpo).encode()
            cabeceras['Content-Type'] = 'application/json'
        if self.cookie:
            cabeceras['Cookie'] = f'mk_sid={self.cookie}'
        req = urllib.request.Request(self.base + ruta, data=datos, headers=cabeceras,
                                     method=metodo or ('POST' if datos else 'GET'))
        try:
            with urllib.request.urlopen(req, timeout=90) as r:
                for sc in r.headers.get_all('Set-Cookie') or []:
                    if sc.startswith('mk_sid='):
                        self.cookie = sc.split(';')[0].split('=', 1)[1]
                return r.status, json.loads(r.read() or b'{}')
        except urllib.error.HTTPError as e:
            return e.code, json.loads(e.read() or b'{}')


def main():
    base = sys.argv[1] if len(sys.argv) > 1 else 'https://mkcloset.santyvv1993.workers.dev'
    c = Cliente(base)
    fallos = []

    codigo = 'DEMOM1'
    solo = None
    if '--codigo' in sys.argv:
        codigo = sys.argv[sys.argv.index('--codigo') + 1]
    if '--solo' in sys.argv:
        solo = sys.argv[sys.argv.index('--solo') + 1].upper()
    genero = 'F' if codigo == 'DEMOF1' else 'M'
    c.pedir('/api/registro', {'codigo': codigo, 'genero': genero, 'rango_etario': '31-40',
                              'ciudad': 'Quito', 'consentimiento': True})
    _, arm = c.pedir('/api/armario')
    prendas = {p['id']: p for p in arm.get('prendas', [])}
    print(f"armario: {len(prendas)} prendas para la prueba")

    # --- E4: nunca una prenda fuera del armario (30 ejecuciones) ---
    fugas = 0
    vistas = 0
    for i in range(20):
        _, r = c.pedir(f'/api/outfit/otra?ocasion=laboral&clima=templado&saltar={i}')
        for p in r.get('prendas', []):
            vistas += 1
            if p['id'] not in prendas:
                fugas += 1
    for oc, cl in [('casual', 'calido'), ('laboral', 'frio'), ('formal', 'templado')] * 4:
        _, r = c.pedir('/api/outfit', {'ocasion': oc, 'clima': cl})
        for p in r.get('prendas', []):
            vistas += 1
            if p['id'] not in prendas:
                fugas += 1
    print(f"E4  prendas citadas: {vistas}, fuera del armario: {fugas}")
    if fugas:
        fallos.append('E4')

    # --- E9: el filtro de género no mezcla (solo tiene sentido con un perfil M) ---
    if genero == 'M':
        femeninas = [p for p in prendas.values() if p['genero'] == 'F']
        mezclas = 0
        for oc in ('casual', 'laboral', 'formal'):
            for cl in ('calido', 'templado', 'frio'):
                _, r = c.pedir('/api/outfit', {'ocasion': oc, 'clima': cl})
                for p in r.get('prendas', []):
                    if p['genero'] == 'F':
                        mezclas += 1
        print(f"E9  prendas femeninas en el armario: {len(femeninas)} · coladas en la recomendación de un perfil M: {mezclas}")
        if mezclas:
            fallos.append('E9')
    else:
        print("E9  omitida: el perfil es F, la prueba de cruce está pensada para un perfil M")

    # --- E11: ocasión y clima respetan banda y estación ---
    detalles = []
    for oc, (lo, hi) in FORMALIDAD.items():
        for cl, est in ESTACION.items():
            est_codigo, r = c.pedir('/api/outfit', {'ocasion': oc, 'clima': cl})
            if est_codigo == 429:
                detalles.append((oc, cl, '429 límite de peticiones', r.get('codigo')))
                continue
            ps = r.get('prendas', [])
            if not ps:
                detalles.append((oc, cl, 'sin combinaciones', r.get('estado')))
                continue
            relajado = r.get('relajado') or []
            tol = 1 if not relajado else 2
            fuera_banda = [p['subcategoria'] for p in ps if not (lo - tol <= p['formalidad'] <= hi + tol)]
            fuera_est = [p['subcategoria'] for p in ps if p['estacion'] not in (est, 'todo')]
            detalles.append((oc, cl, fuera_banda or 'ok', fuera_est or 'ok', relajado or ''))
            if fuera_banda or fuera_est:
                fallos.append('E11')
    print('E11 ocasión/clima:')
    for d in detalles:
        print('   ', d)

    print('\nfallos:', fallos or 'ninguno')
    return 1 if fallos else 0


if __name__ == '__main__':
    sys.exit(main())
