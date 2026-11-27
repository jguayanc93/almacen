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
