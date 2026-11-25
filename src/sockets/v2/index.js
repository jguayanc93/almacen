// Namespace /v2 de Socket.IO: convive con el namespace por defecto que usa la versión actual.
const { crearRegistrador } = require('./evento');
const sistema = require('./handlers/sistema');

// Cada módulo de handlers exporta registrar(definirEvento). Se irán agregando por etapa.
const MODULOS = [sistema];

function registrarV2(io) {
    const nsp = io.of('/v2');
    nsp.on('connection', (socket) => {
        const definirEvento = crearRegistrador(socket, nsp);
        for (const modulo of MODULOS) modulo.registrar(definirEvento);
    });
    return nsp;
}

module.exports = { registrarV2 };
