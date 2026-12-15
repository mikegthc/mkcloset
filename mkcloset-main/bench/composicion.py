"""REQ-17 — comprobación geométrica de la composición del outfit.

El defecto reportado (1-dic): la etiqueta de la primera fila caía dentro de la imagen de la
segunda, y como el SVG pinta en orden, la imagen de abajo tapaba el texto de arriba. Este banco
arma la composición con prendas de mentira y comprueba, con las cajas reales del navegador
(getBBox), que ningún texto se cruce con ninguna celda y que nada se salga del viewBox.

Uso: .venv/Scripts/python bench/composicion.py [base]
Sin argumento levanta un servidor local sobre public/ (no necesita D1 ni el modelo).
"""
import http.server
import json
import mimetypes
import socket
import socketserver
import sys
import threading
from pathlib import Path

from playwright.sync_api import sync_playwright

APP = Path(__file__).resolve().parent.parent
fallos = []
comprobaciones = 0


def chequear(nombre, cond, detalle=""):
    global comprobaciones
    comprobaciones += 1
    print(("OK    " if cond else "FALLA ") + nombre + (f" — {detalle}" if detalle else ""))
    if not cond:
        fallos.append(nombre)


def servir(carpeta):
    mimetypes.add_type("text/javascript", ".mjs")
    mimetypes.add_type("application/wasm", ".wasm")
    mimetypes.add_type("application/octet-stream", ".onnx")
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        puerto = s.getsockname()[1]

    class H(http.server.SimpleHTTPRequestHandler):
        def __init__(self, *a, **k):
            super().__init__(*a, directory=str(carpeta), **k)

        def log_message(self, *a):
            pass

    httpd = socketserver.TCPServer(("127.0.0.1", puerto), H)
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    return f"http://127.0.0.1:{puerto}"


JS = """async () => {
  const { composicion } = await import('/vistas/outfit.js');

  // miniatura de mentira: un PNG 3:4 cualquiera, del tamaño real que guarda la app
  const c = document.createElement('canvas');
  c.width = 256; c.height = 341;
  const x = c.getContext('2d');
  x.fillStyle = '#3a6'; x.fillRect(0, 0, 256, 341);
  const mini = c.toDataURL('image/png');

  const prendas = [
    { id: 1, categoria: 'superior', subcategoria: 'camisa', color_primario: 'blanco', miniatura: mini },
    { id: 2, categoria: 'inferior', subcategoria: 'pantalon', color_primario: 'beige', miniatura: mini },
    { id: 3, categoria: 'abrigo', subcategoria: 'chaqueta', color_primario: 'beige', miniatura: mini },
    { id: 4, categoria: 'calzado', subcategoria: 'zapato', color_primario: 'marron', miniatura: mini },
  ];

  const resultado = [];
  for (const cantidad of [2, 3, 4]) {
    const html = composicion({ prendas: prendas.slice(0, cantidad) });
    if (!html) { resultado.push({ cantidad, error: 'sin composición' }); continue; }
    const contenedor = document.createElement('div');
    contenedor.style.width = '390px';
    contenedor.innerHTML = html;
    document.body.appendChild(contenedor);

    const svg = contenedor.querySelector('svg');
    const vb = svg.viewBox.baseVal;
    const grupos = svg.querySelectorAll('g').length;
    const celdas = [...svg.querySelectorAll('rect[fill="var(--fondo-2)"]')].map((n) => {
      const b = n.getBBox();
      return { x: b.x, y: b.y, w: b.width, h: b.height };
    });
    const textos = [...svg.querySelectorAll('text')].map((n) => {
      const b = n.getBBox();
      return { texto: n.textContent, x: b.x, y: b.y, w: b.width, h: b.height };
    });

    const choques = [];
    for (const t of textos) {
      for (const c of celdas) {
        const cruza = t.x < c.x + c.w && t.x + t.w > c.x && t.y < c.y + c.h && t.y + t.h > c.y;
        if (cruza) choques.push(`${t.texto} (${t.x.toFixed(0)},${t.y.toFixed(0)}) con celda (${c.x.toFixed(0)},${c.y.toFixed(0)})`);
      }
    }
    const fuera = [...celdas, ...textos].filter((b) =>
      b.x < -0.5 || b.y < -0.5 || b.x + b.w > vb.width + 0.5 || b.y + b.h > vb.height + 0.5).length;

    resultado.push({ cantidad, grupos, celdas: celdas.length, textos: textos.length,
                     choques, fuera, ancho: vb.width, alto: vb.height });
    contenedor.remove();
  }
  return resultado;
}"""


def main():
    base = sys.argv[1].rstrip("/") if len(sys.argv) > 1 else servir(APP / "public")
    print(f"base: {base}\n")

    with sync_playwright() as p:
        nav = p.chromium.launch()
        pag = nav.new_page(viewport={"width": 390, "height": 844})
        pag.goto(base + "/", wait_until="networkidle")
        filas = pag.evaluate(JS)

        for fila in filas:
            if fila.get("error"):
                chequear(f"composición con {fila['cantidad']} piezas", False, fila["error"])
                continue
            n = fila["cantidad"]
            chequear(f"con {n} piezas: hay {n} celdas y {n} etiquetas",
                     fila["grupos"] == n and fila["celdas"] == n and fila["textos"] == n,
                     f"{fila['grupos']} grupos / {fila['celdas']} celdas / {fila['textos']} etiquetas")
            chequear(f"con {n} piezas: ninguna etiqueta se cruza con una celda",
                     not fila["choques"], "; ".join(fila["choques"])[:200])
            chequear(f"con {n} piezas: todo entra en el viewBox",
                     fila["fuera"] == 0, f"{fila['fuera']} fuera de {fila['ancho']}×{fila['alto']}")
        nav.close()

    print()
    print(f"{comprobaciones - len(fallos)}/{comprobaciones} comprobaciones correctas")
    print("FALLOS:", len(fallos))
    for f in fallos:
        print(" -", f)
    sys.exit(1 if fallos else 0)


if __name__ == "__main__":
    main()
