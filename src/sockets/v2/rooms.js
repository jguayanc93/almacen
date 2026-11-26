// Rooms (salas) por pantalla: cada equipo recibe los avisos de la pantalla que tiene abierta.
const { ErrorApp } = require('./middlewares/errores');

// vista (id del frontend) -> room
const ROOMS_POR_VISTA = {
    ventanilla: 'ZONA VENTANILLA',
    principal: 'ZONA PRINCIPAL',
    mym: 'ZONA MYM',
    despacho: 'ZONA DESPACHO',
    z1: 'ZONA Z1',
    z2: 'ZONA Z2',
    z3: 'ZONA Z3',
    desconocido: 'ZONA desconocido',
    'zona-mym': 'ZONA MYM UNICA', // solo v2: la versión actual no tiene zona propia para M&M
    opciones: 'ZONA OPCIONES', // solo v2: buscar documento, rutas de clientes, usuarios
};

const ROOMS_VALIDAS = new Set(Object.values(ROOMS_POR_VISTA));

/** Saca al socket de cualquier room de vista y lo une a la de `vista` (o a ninguna si vista es null). */
async function entrarAVista(socket, vista) {
    let destino = null;
    if (vista != null) {
        destino = ROOMS_POR_VISTA[vista];
        if (!destino) throw new ErrorApp('Vista desconocida.', 'VISTA_INVALIDA');
    }
    for (const room of [...socket.rooms]) {
        if (ROOMS_VALIDAS.has(room) && room !== destino) await socket.leave(room);
    }
    if (destino) await socket.join(destino);
    return destino;
}

module.exports = { ROOMS_POR_VISTA, entrarAVista };
