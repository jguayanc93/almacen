// Avisos de cambio a las pantallas abiertas (en todos los equipos).
//
// Las pantallas escuchan 'documentos:actualizado' y recargan su lista. Los cambios hechos desde la app
// avisan al instante (aquí); los hechos por fuera (p.ej. el sistema que programa facturas) los detecta
// el vigía en menos de 5 s (ver servicios/vigia.js).
const { olvidarListas } = require('../../servicios/maestro.service');
const { olvidarListasZonas } = require('../../servicios/zonas.service');
const { olvidarListasDespacho } = require('../../servicios/despacho.service');
const { EVENTO } = require('../../servicios/vigia');
const { ROOMS_POR_VISTA } = require('./rooms');

const ROOM_OPCIONES = ROOMS_POR_VISTA.opciones;

/** Descarta las listas en caché de todas las pantallas (la próxima consulta las arma de nuevo). */
function olvidarTodasLasListas() {
    olvidarListas();
    olvidarListasZonas();
    olvidarListasDespacho();
}

/**
 * Un documento cambió de estado: deja constancia en el log, descarta las listas recientes
 * y avisa a maestros, zonas, despacho y opciones.
 */
async function avisarCambioDocumentos({ vigia }, registro) {
    if (registro) console.log(`[v2] ${registro}`);
    olvidarTodasLasListas();
    await vigia.cambioPropio();
}

/** Cambio que solo afecta a las pantallas de Opciones (p.ej. usuarios): no recarga maestros ni zonas. */
function avisarCambioOpciones({ nsp }, registro) {
    if (registro) console.log(`[v2] ${registro}`);
    nsp.to(ROOM_OPCIONES).emit(EVENTO);
}

module.exports = { avisarCambioDocumentos, avisarCambioOpciones, olvidarTodasLasListas };
