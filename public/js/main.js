// Punto de entrada de la v2: menú lateral, navegación por hash y montaje de vistas.
import { MENU, pantallas, crearIcono } from './menu.js';
import { el, vaciar } from './dom.js';
import { pedir } from './api.js';
import { toast } from './ui/toast.js';
import { iniciarIndicadorConexion, alCambiarConexion } from './ui/conexion.js';

const PANTALLAS = pantallas();
const RUTA_INICIO = '#/inicio';

const $ = (id) => document.getElementById(id);
const menuLateral = $('menu-lateral');
const fondoMenu = $('menu-fondo');
const botonMenu = $('boton-menu');

// ---------- Menú lateral ----------

function enlace(item, { hijo = false } = {}) {
    return el('a', {
        href: item.ruta, class: `menu-enlace ${hijo ? 'pl-11' : ''}`, dataset: { pantalla: item.id },
    },
        hijo ? null : crearIcono(item.icono),
        el('span', { class: 'flex-1 truncate' }, item.titulo),
        item.modulo ? null : el('span', { class: 'text-[10px] font-semibold uppercase tracking-wide text-slate-500' }, 'pronto'),
    );
}

function grupo(item) {
    const idLista = `grupo-${item.id}`;
    const flecha = crearIcono('flecha', 'h-4 w-4 transition-transform');
    const boton = el('button', {
        type: 'button', class: 'menu-enlace', 'aria-expanded': 'false', 'aria-controls': idLista,
        dataset: { grupo: item.id },
        onclick: () => alternarGrupo(boton, lista, flecha),
    }, crearIcono(item.icono), el('span', { class: 'flex-1 text-left' }, item.titulo), flecha);

    const lista = el('ul', { id: idLista, class: 'mt-1 space-y-1', hidden: true },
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
    const activo = menuLateral.querySelector(`[data-pantalla="${pantalla.id}"]`);
    if (!activo) return;
    activo.setAttribute('aria-current', 'page');
    // abrir el grupo que contiene la pantalla activa
    const lista = activo.closest('ul[id^="grupo-"]');
    if (lista && lista.hidden) {
        const boton = menuLateral.querySelector(`[aria-controls="${lista.id}"]`);
        alternarGrupo(boton, lista, boton.querySelector('svg:last-child'), true);
    }
}

function abrirMenuMovil(abrir) {
    menuLateral.classList.toggle('-translate-x-full', !abrir);
    fondoMenu.hidden = !abrir;
    botonMenu.setAttribute('aria-expanded', String(abrir));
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
    $('titulo-vista').textContent = pantalla.titulo;
    $('grupo-vista').textContent = pantalla.grupo ?? '';
    document.title = `${pantalla.tituloCompleto} · Almacén`;

    const contenedor = vaciar($('vista'));
    try {
        const modulo = await import(pantalla.modulo ?? './vistas/pendiente.js');
        if (id !== navegacion) return; // el usuario ya navegó a otra pantalla
        await entrarRoom(pantalla.room ?? null);
        desmontarActual = modulo.montar(contenedor, { pantalla, pantallas: PANTALLAS, consulta: new URLSearchParams(parametros) }) ?? null;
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

botonMenu.addEventListener('click', () => abrirMenuMovil(menuLateral.classList.contains('-translate-x-full')));
fondoMenu.addEventListener('click', () => abrirMenuMovil(false));
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') abrirMenuMovil(false); });

window.addEventListener('hashchange', navegar);
if (!location.hash) location.replace(RUTA_INICIO);
navegar();
