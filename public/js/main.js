// Punto de entrada de la app: menú lateral, navegación por hash y montaje de vistas.
import { MENU, pantallas, crearIcono } from './menu.js';
import { el, vaciar } from './dom.js';
import { pedir } from './api.js';
import { toast } from './ui/toast.js';
import { iniciarIndicadorConexion, alCambiarConexion } from './ui/conexion.js';
import { montarConAcceso } from './ui/accesoAdmin.js';
import { menuPlegado, plegarMenu, vistaCompacta, usarVistaCompacta } from './ui/preferencias.js';

const PANTALLAS = pantallas();
const RUTA_INICIO = '#/inicio';
// Pantallas retiradas -> la que las reemplaza (p.ej. una PC que quedó abierta en "Almacén Principal · Local").
const REEMPLAZOS = [[/^#\/maestro\/(principal|mym)\/[LP]$/, '#/maestro/$1/G']];

const $ = (id) => document.getElementById(id);
const raiz = document.documentElement;
const menuLateral = $('menu-lateral');
const fondoMenu = $('menu-fondo');
const botonMenu = $('boton-menu');
const botonCompacta = $('boton-compacta');
const escritorio = window.matchMedia('(min-width: 1024px)'); // mismo corte que "lg" en Tailwind

// ---------- Menú lateral ----------
// Escritorio: fijo, plegable a una franja de íconos (el botón ☰ lo pliega/despliega y cada PC lo recuerda).
// Plegado, al tocar un grupo el menú se "asoma" encima del contenido y se vuelve a plegar al elegir pantalla.
// Móvil/tablet: oculto, el botón ☰ lo abre encima del contenido.

function enlace(item, { hijo = false } = {}) {
    return el('a', {
        href: item.ruta, class: `menu-enlace ${hijo ? 'pl-11' : ''}`,
        'aria-label': hijo ? null : item.titulo, // plegado solo se ve el ícono
        dataset: hijo ? { pantalla: item.id } : { pantalla: item.id, titulo: item.titulo },
    },
        hijo ? null : crearIcono(item.icono),
        el('span', { class: `flex-1 truncate ${hijo ? '' : 'menu-texto'}` }, item.titulo),
        item.admin ? el('span', { title: 'Solo administradores: pide el número de trabajador al entrar' },
            crearIcono('candado', 'h-3.5 w-3.5 text-slate-400'), el('span', { class: 'sr-only' }, ' (solo administradores)')) : null,
    );
}

function grupo(item) {
    const idLista = `grupo-${item.id}`;
    const flecha = crearIcono('flecha', 'menu-texto h-4 w-4 transition-transform');
    const boton = el('button', {
        type: 'button', class: 'menu-enlace', 'aria-expanded': 'false', 'aria-controls': idLista, 'aria-label': item.titulo,
        dataset: { grupo: item.id, titulo: item.titulo },
        onclick: () => {
            if (plegadoEnEscritorio() && !raiz.classList.contains('menu-asomado')) {
                asomarMenu(true);
                alternarGrupo(boton, lista, flecha, true);
            } else {
                alternarGrupo(boton, lista, flecha);
            }
        },
    }, crearIcono(item.icono), el('span', { class: 'menu-texto flex-1 truncate text-left' }, item.titulo), flecha);

    const lista = el('ul', { id: idLista, class: 'menu-sublista mt-1 space-y-1', hidden: true },
        item.hijos.map((h) => h.separador
            ? el('li', { class: 'px-11 pt-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500' }, h.separador)
            : el('li', {}, enlace(h, { hijo: true }))),
    );
    return el('li', {}, boton, lista);
}

function alternarGrupo(boton, lista, flecha, abrir = lista.hidden) {
    lista.hidden = !abrir;
    boton.setAttribute('aria-expanded', String(abrir));
    flecha.classList.toggle('rotate-90', abrir);
}

function construirMenu() {
    vaciar($('menu-navegacion'), el('ul', { class: 'space-y-1' },
        MENU.map((item) => item.hijos ? grupo(item) : el('li', {}, enlace(item)))));
}

function marcarActivo(pantalla) {
    menuLateral.querySelectorAll('[aria-current]').forEach((a) => a.removeAttribute('aria-current'));
    menuLateral.querySelectorAll('.contiene-activa').forEach((b) => b.classList.remove('contiene-activa'));
    const activo = menuLateral.querySelector(`[data-pantalla="${pantalla.id}"]`);
    if (!activo) return;
    activo.setAttribute('aria-current', 'page');
    // abrir el grupo que contiene la pantalla activa (plegado, se resalta el ícono del grupo)
    const lista = activo.closest('ul[id^="grupo-"]');
    if (!lista) return;
    const boton = menuLateral.querySelector(`[aria-controls="${lista.id}"]`);
    boton.classList.add('contiene-activa');
    if (lista.hidden) alternarGrupo(boton, lista, boton.querySelector('svg:last-child'), true);
}

function abrirMenuMovil(abrir) {
    menuLateral.classList.toggle('-translate-x-full', !abrir);
    fondoMenu.hidden = !abrir;
    if (!escritorio.matches) botonMenu.setAttribute('aria-expanded', String(abrir));
}

const plegadoEnEscritorio = () => escritorio.matches && menuPlegado();

/** Plegado: abre el menú completo encima del contenido (true) o lo vuelve a plegar (false). */
function asomarMenu(asomar) {
    raiz.classList.toggle('menu-asomado', asomar);
    actualizarBotonMenu();
}

/** Texto, estado y ayudas del botón ☰ y de los íconos del menú según el modo actual. */
function actualizarBotonMenu() {
    const plegado = plegadoEnEscritorio();
    let texto;
    if (escritorio.matches) {
        texto = plegado ? 'Desplegar menú' : 'Plegar menú';
        botonMenu.setAttribute('aria-expanded', String(!plegado || raiz.classList.contains('menu-asomado')));
    } else {
        texto = 'Abrir menú';
        botonMenu.setAttribute('aria-expanded', String(!menuLateral.classList.contains('-translate-x-full')));
    }
    botonMenu.setAttribute('aria-label', texto);
    botonMenu.title = texto;
    // plegado, al pasar el mouse sobre un ícono se ve el nombre
    menuLateral.querySelectorAll('[data-titulo]').forEach((n) => {
        if (plegado) n.title = n.dataset.titulo; else n.removeAttribute('title');
    });
}

function alternarMenu() {
    if (escritorio.matches) {
        plegarMenu(!menuPlegado());
        actualizarBotonMenu();
    } else {
        abrirMenuMovil(menuLateral.classList.contains('-translate-x-full'));
    }
}

// ---------- Vista compacta ----------

function actualizarBotonCompacta() {
    botonCompacta.setAttribute('aria-pressed', String(vistaCompacta()));
}

// ---------- Navegación ----------

let desmontarActual = null;
let roomActual = null;
let navegacion = 0;

async function entrarRoom(room) {
    roomActual = room;
    try {
        await pedir('vista:entrar', { vista: room });
    } catch {
        // sin conexión: se reintenta al reconectar (ver alCambiarConexion)
    }
}

// Las rutas aceptan parámetros después de "?" (p.ej. #/opciones/rutas-clientes?documento=F009-0605364).
// Las vistas los reciben en `consulta`; para cambiarlos sin volver a montar la vista usan history.replaceState.
async function navegar() {
    const [ruta, parametros = ''] = location.hash.split('?');
    const reemplazo = REEMPLAZOS.find(([patron]) => patron.test(ruta));
    if (reemplazo) {
        location.replace(ruta.replace(...reemplazo) + (parametros ? `?${parametros}` : ''));
        return;
    }
    const pantalla = PANTALLAS.find((p) => p.ruta === ruta);
    if (!pantalla) {
        location.replace(RUTA_INICIO);
        return;
    }
    const id = ++navegacion;
    desmontarActual?.();
    desmontarActual = null;

    marcarActivo(pantalla);
    abrirMenuMovil(false);
    asomarMenu(false);
    $('titulo-vista').textContent = pantalla.titulo;
    $('grupo-vista').textContent = pantalla.grupo ?? '';
    document.title = `${pantalla.tituloCompleto} · Almacén`;

    const contenedor = vaciar($('vista'));
    try {
        const modulo = await import(pantalla.modulo);
        if (id !== navegacion) return; // el usuario ya navegó a otra pantalla
        await entrarRoom(pantalla.room ?? null);
        const montar = (destino) => modulo.montar(destino, { pantalla, pantallas: PANTALLAS, consulta: new URLSearchParams(parametros) });
        // pantallas de administrador: se montan recién cuando entra un administrador (ver ui/accesoAdmin.js)
        desmontarActual = (pantalla.admin ? montarConAcceso(contenedor, { pantalla, montar }) : montar(contenedor)) ?? null;
    } catch (e) {
        console.error(e);
        toast.error('No se pudo abrir la pantalla.');
    }
}

// ---------- Inicio ----------

construirMenu();
iniciarIndicadorConexion($('indicador-conexion'), $('aviso-desconexion'));
alCambiarConexion((estado) => {
    if (estado === 'conectado' && roomActual) entrarRoom(roomActual);
});

actualizarBotonMenu();
actualizarBotonCompacta();
escritorio.addEventListener('change', () => { abrirMenuMovil(false); asomarMenu(false); });

botonMenu.addEventListener('click', alternarMenu);
botonCompacta.addEventListener('click', () => { usarVistaCompacta(!vistaCompacta()); actualizarBotonCompacta(); });
fondoMenu.addEventListener('click', () => abrirMenuMovil(false));
document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    abrirMenuMovil(false);
    asomarMenu(false);
});
// elegir una pantalla cierra el menú móvil / asomado (también si es la misma que ya está abierta)
menuLateral.addEventListener('click', (e) => {
    if (!e.target.closest('a')) return;
    abrirMenuMovil(false);
    asomarMenu(false);
});
// menú asomado: se vuelve a plegar al tocar fuera de él
document.addEventListener('pointerdown', (e) => {
    if (raiz.classList.contains('menu-asomado') && !menuLateral.contains(e.target) && !botonMenu.contains(e.target)) asomarMenu(false);
});

window.addEventListener('hashchange', navegar);
if (!location.hash) location.replace(RUTA_INICIO);
navegar();
