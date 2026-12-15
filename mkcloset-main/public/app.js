import * as api from './api.js';
import registro from './vistas/registro.js';
import alta from './vistas/alta.js';
import armario from './vistas/armario.js';
import outfit from './vistas/outfit.js';
import cuenta from './vistas/cuenta.js';

const contenedor = document.getElementById('vista');
const riel = document.getElementById('riel');
const botonSalir = document.getElementById('btn-salir');
const cajaAviso = document.getElementById('aviso');

const vistas = { registro, alta, armario, outfit, cuenta };
const estado = { perfil: null, registrado: false };

let temporizadorAviso = null;
export const avisar = (texto, tipo = 'ok') => {
  cajaAviso.textContent = texto;
  cajaAviso.className = `aviso ${tipo === 'error' ? 'error' : ''}`;
  clearTimeout(temporizadorAviso);
  temporizadorAviso = setTimeout(() => cajaAviso.classList.add('oculto'), 5200);
};

const rutaActual = () => (location.hash.replace(/^#\/?/, '') || '').split('?')[0] || (estado.registrado ? 'armario' : 'registro');

const pintar = async () => {
  const nombre = rutaActual();
  const vista = vistas[nombre] ? nombre : 'armario';

  if (!estado.registrado && vista !== 'registro') {
    location.hash = '#/registro';
    return;
  }
  if (estado.registrado && vista === 'registro') {
    location.hash = '#/armario';
    return;
  }

  contenedor.innerHTML = '';
  riel.classList.toggle('oculto', !estado.registrado);
  botonSalir.classList.toggle('oculto', !estado.registrado);
  document.querySelectorAll('.riel a').forEach((a) => {
    a.classList.toggle('activo', a.dataset.ruta === vista);
  });

  await vistas[vista](contenedor, {
    api,
    estado,
    avisar,
    navegar: (destino) => { location.hash = `#/${destino}`; },
    refrescarPerfil,
  });
};

const refrescarPerfil = async () => {
  try {
    const r = await api.yo();
    estado.registrado = !!r.registrado;
    estado.perfil = r.perfil ?? null;
  } catch {
    estado.registrado = false;
    estado.perfil = null;
  }
  return estado;
};

botonSalir.addEventListener('click', async () => {
  // el código de acceso se vuelve a pedir: la cookie se borra desde el navegador
  document.cookie = 'mk_sid=; Max-Age=0; Path=/';
  estado.registrado = false;
  estado.perfil = null;
  location.hash = '#/registro';
  location.reload();
});

window.addEventListener('hashchange', pintar);

const arrancar = async () => {
  await refrescarPerfil();
  if (!location.hash) location.hash = estado.registrado ? '#/armario' : '#/registro';
  await pintar();
};

arrancar();
