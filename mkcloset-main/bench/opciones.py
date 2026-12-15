"""REQ-02 — «Otra opción» y «Volver a generar» no repiten.

Antes: la lista de alternativas era el top 20 del motor, con la misma prenda en 8 de las 20;
`saltar` vivía en memoria (se perdía al navegar) y al pasarse del final repetía la última para
siempre. «Volver a generar» recomputaba y devolvía la misma combinación.

Ahora: la lista se diversifica (ninguna prenda más de 3 veces), el índice se guarda por sesión y
al agotarse se dice. Este banco comprueba las tres cosas.

Uso: .venv/Scripts/python bench/opciones.py [base]
"""
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

BASE = (sys.argv[1] if len(sys.argv) > 1 else "https://mkcloset.santyvv1993.workers.dev").rstrip("/")

fallos = []
comprobaciones = 0


def chequear(nombre, cond, detalle=""):
    global comprobaciones
    comprobaciones += 1
    print(("OK    " if cond else "FALLA ") + nombre + (f" — {detalle}" if detalle else ""))
    if not cond:
        fallos.append(nombre)


JS_API = """async () => {
  const post = async (cuerpo) => (await fetch('/api/outfit', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin', body: JSON.stringify(cuerpo) })).json();
  const otra = async (i) => (await fetch(
      `/api/outfit/otra?ocasion=laboral&clima=templado&saltar=${i}`,
      { credentials: 'same-origin' })).json();

  const primera = await post({ ocasion: 'laboral', clima: 'templado' });
  if (primera.estado) return { error: primera.estado, mensaje: primera.mensaje };
  const total = primera.total;
  const combinaciones = [(primera.prendas || []).map((p) => p.id).sort()];
  const indiceInicial = primera.indice;

  for (let i = 0; i < total; i++) {
    if (i === indiceInicial) continue;   // esa ya salió en `primera`
    const r = await otra(i);
    if (r.estado) { combinaciones.push('ESTADO:' + r.estado); break; }
    combinaciones.push((r.prendas || []).map((p) => p.id).sort());
  }
  // una de más: tiene que contestar sin_alternativas, no repetir la última
  const sobrante = await otra(total);

  // y «Volver a generar» desde lo ya visto: combinación distinta y texto nuevo
  const desde = total;
  const regen = await post({ ocasion: 'laboral', clima: 'templado', forzar: true, desde });
  return {
    total, indiceInicial, combinaciones,
    sobrante: sobrante.estado || 'sin_estado',
    sobranteMensaje: sobrante.mensaje || '',
    regen: (regen.prendas || []).map((p) => p.id).sort(),
    regenOrigen: regen.origen,
    regenTexto: (regen.justificacion || '').slice(0, 80),
    restantes: primera.restantes,
  };
}"""

with sync_playwright() as p:
    nav = p.chromium.launch()
    ctx = nav.new_context(viewport={"width": 390, "height": 900})
    pag = ctx.new_page()
    errores = []
    pag.on("pageerror", lambda e: errores.append(str(e)[:200]))
    pag.goto(BASE + "/", wait_until="networkidle")
    pag.evaluate("""async () => fetch('/api/registro', {method:'POST', headers:{'Content-Type':'application/json'},
        credentials:'same-origin',
        body: JSON.stringify({codigo:'DEMOF1', genero:'F', rango_etario:'25-30', ciudad:'Quito',
                              consentimiento:true, texto_consentimiento:'qa-opciones'})})""")
    pag.reload(wait_until="networkidle")

    r = pag.evaluate(JS_API)
    if r.get("error"):
        chequear("el armario demo arma un outfit", False, f"{r['error']}: {r.get('mensaje')}")
    else:
        combinaciones = r["combinaciones"]
        validas = [c for c in combinaciones if isinstance(c, list)]
        chequear("hay más de una combinación distinta", r["total"] >= 2, f"total {r['total']}")
        firmas = ["|".join(c) for c in validas]
        chequear("ninguna combinación se repite", len(set(firmas)) == len(firmas),
                 f"{len(firmas) - len(set(firmas))} repetidas de {len(firmas)}")

        usos = {}
        for c in validas:
            for pid in c:
                usos[pid] = usos.get(pid, 0) + 1
        tope = max(usos.values()) if usos else 0
        chequear("ninguna prenda aparece más de 3 veces", tope <= 3, f"máximo {tope} apariciones")

        chequear("al agotarse contesta sin_alternativas", r["sobrante"] == "sin_alternativas", r["sobrante"])
        chequear("el mensaje de fin dice qué hacer",
                 "volver a generar" in r["sobranteMensaje"].lower() and "prendas" in r["sobranteMensaje"].lower(),
                 r["sobranteMensaje"][:90])

        chequear("«Volver a generar» devuelve otra combinación",
                 r["regen"] and "|".join(r["regen"]) != "|".join(validas[-1]),
                 f"{r['regen']} vs {validas[-1]}")
        chequear("«Volver a generar» no sale de la caché", r["regenOrigen"] != "cache", r["regenOrigen"])

        # UI: la tarjeta muestra el contador y el botón desaparece al agotarse
        pag.evaluate("location.hash = '#/outfit'")
        pag.wait_for_timeout(2500)
        pag.locator("#btn-armar").click()
        pag.wait_for_timeout(7000)
        antes = pag.evaluate("[...document.querySelectorAll('.resultado .pieza strong')].map(e => e.textContent).join('|')")
        tiene_contador = pag.evaluate("!!document.querySelector('.trazabilidad')")
        chequear("la tarjeta muestra la trazabilidad con el contador", tiene_contador)
        pag.locator("#btn-otra").click()
        pag.wait_for_timeout(2000)
        despues = pag.evaluate("[...document.querySelectorAll('.resultado .pieza strong')].map(e => e.textContent).join('|')")
        chequear("«Otra opción» cambia lo que se ve", antes != despues, f"{antes} -> {despues}")

        # agotar de verdad, como lo haría una persona: pulsar hasta que no haya más
        total = r["total"]
        agotado = False
        for _ in range(total + 2):
            if pag.locator("#btn-otra").count() == 0:
                agotado = True
                break
            pag.locator("#btn-otra").click()
            pag.wait_for_timeout(1500)
        texto = pag.evaluate("document.body.innerText")
        chequear("«Otra opción» desaparece cuando no quedan", agotado)
        chequear("al agotar, la pantalla dice que se terminaron las opciones",
                 "se terminaron" in texto.lower(), texto[:120].replace(chr(10), " | "))
        salidas = pag.evaluate("({ alta: !!document.querySelector('#btn-alta2'), otra: !!document.querySelector('#btn-otra2'), html: (document.querySelector('.botones:last-of-type') || {}).outerHTML?.slice(0, 80) || '' })")
        chequear("y ofrece las dos salidas", salidas["alta"] and salidas["otra"], str(salidas))

    chequear("sin errores de consola", not errores, "; ".join(errores[:3]))
    nav.close()

print()
print(f"{comprobaciones - len(fallos)}/{comprobaciones} comprobaciones correctas")
print("FALLOS:", len(fallos))
for f in fallos:
    print(" -", f)
sys.exit(1 if fallos else 0)
