// Preferencias de pantalla de ESTA PC (se guardan en el navegador; cada PC tiene las suyas).
// Al abrir la página las aplica js/preferencias.js (mismas claves); aquí se leen y se cambian.
const raiz = document.documentElement;

const CLAVE_MENU = 'almacen.menuPlegado';
const CLAVE_COMPACTA = 'almacen.vistaCompacta';

function guardar(clave, activo) {
    try {
        localStorage.setItem(clave, activo ? '1' : '0');
    } catch {
        // navegador sin almacenamiento: la preferencia dura hasta recargar la página
    }
}

export const menuPlegado = () => raiz.classList.contains('menu-plegado');

export function plegarMenu(plegado) {
    raiz.classList.toggle('menu-plegado', plegado);
    raiz.classList.remove('menu-asomado');
    guardar(CLAVE_MENU, plegado);
}

export const vistaCompacta = () => raiz.classList.contains('vista-compacta');

export function usarVistaCompacta(compacta) {
    raiz.classList.toggle('vista-compacta', compacta);
    guardar(CLAVE_COMPACTA, compacta);
}

function leer(clave) {
    try {
        return localStorage.getItem(clave) === '1';
    } catch {
        return false;
    }
}

// Maestros: "Listos primero" (los documentos listos para checking arriba). Por defecto, orden de llegada.
const CLAVE_LISTOS_PRIMERO = 'almacen.listosPrimero';
export const listosPrimero = () => leer(CLAVE_LISTOS_PRIMERO);
export const usarListosPrimero = (activo) => guardar(CLAVE_LISTOS_PRIMERO, activo);

// Tablas minimizadas (pantallas de zona): una clave por pantalla y tabla, p.ej. 'zona-z2.imprimir'.
export const tablaPlegada = (id) => leer(`almacen.plegada.${id}`);
export const plegarTabla = (id, plegada) => guardar(`almacen.plegada.${id}`, plegada);

// Ventanilla: mostrar también las facturas de M&M. Por defecto solo las del Almacén Principal.
const CLAVE_VENTANILLA_MYM = 'almacen.ventanillaConMyM';
export const ventanillaConMyM = () => leer(CLAVE_VENTANILLA_MYM);
export const usarVentanillaConMyM = (activo) => guardar(CLAVE_VENTANILLA_MYM, activo);
