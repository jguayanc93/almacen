// Avisos de cambio a las pantallas de AMBAS versiones mientras conviven.
//
// La versión actual escucha 'f5' (namespace "/") y recarga la pantalla que tenga abierta;
// la v2 recibe 'maestro:actualizado' a través del vigía.

// Rooms de la versión actual (mismo listado que rango_zonas.js)
const ROOMS_VERSION_ACTUAL = [
    'ZONA Z1', 'ZONA Z2', 'ZONA Z3', 'ZONA desconocido',
    'ZONA VENTANILLA', 'ZONA PRINCIPAL', 'ZONA MYM', 'ZONA DESPACHO', 'ZONA DOCUMENTO',
];

/** Un documento cambió de estado desde la v2: refrescar maestros, zonas y despacho en las dos versiones. */
function avisarCambioDocumentos({ io, vigia }) {
    io.of('/').to(ROOMS_VERSION_ACTUAL).emit('f5');
    return vigia.cambioPropio();
}

module.exports = { avisarCambioDocumentos };
