// Avisos de cambio a las pantallas de AMBAS versiones mientras conviven.
//
// La versión actual escucha 'f5' (namespace "/") y recarga la pantalla que tenga abierta;
// la v2 recibe 'documentos:actualizado' a través del vigía.
const { olvidarListas } = require('../../servicios/maestro.service');
const { olvidarListasZonas } = require('../../servicios/zonas.service');
const { olvidarListasDespacho } = require('../../servicios/despacho.service');

// Rooms de la versión actual (mismo listado que rango_zonas.js)
const ROOMS_VERSION_ACTUAL = [
    'ZONA Z1', 'ZONA Z2', 'ZONA Z3', 'ZONA desconocido',
    'ZONA VENTANILLA', 'ZONA PRINCIPAL', 'ZONA MYM', 'ZONA DESPACHO', 'ZONA DOCUMENTO',
];

/**
 * Un documento cambió de estado desde la v2: deja constancia en el log, descarta las listas recientes
 * y refresca maestros, zonas y despacho en las dos versiones.
 */
async function avisarCambioDocumentos({ io, vigia }, registro) {
    if (registro) console.log(`[v2] ${registro}`);
    olvidarListas();
    olvidarListasZonas();
    olvidarListasDespacho();
    io.of('/').to(ROOMS_VERSION_ACTUAL).emit('f5');
    await vigia.cambioPropio();
}

module.exports = { avisarCambioDocumentos };
