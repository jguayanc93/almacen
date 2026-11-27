// Preferencias de pantalla de ESTA PC, aplicadas ANTES de pintar la página (script clásico en <head>)
// para que el menú no aparezca abierto y luego se pliegue de golpe.
//  - menú plegado: por defecto plegado en pantallas de 1440 px de ancho o menos (monitores de 18,5"-19")
//  - vista compacta: apagada por defecto
// Las cambian los botones de la cabecera (ver js/ui/preferencias.js, mismas claves).
(function () {
    var raiz = document.documentElement;
    function leer(clave) {
        try { return localStorage.getItem(clave); } catch (e) { return null; }
    }
    var plegado = leer('almacen.menuPlegado');
    if (plegado === null ? window.innerWidth <= 1440 : plegado === '1') raiz.classList.add('menu-plegado');
    if (leer('almacen.vistaCompacta') === '1') raiz.classList.add('vista-compacta');
})();
