// Eventos de la app en el namespace /v2 de Socket.IO (el nombre viene de cuando convivía con la versión anterior).
const { crearRegistrador } = require('./evento');
const { crearVigia } = require('../../servicios/vigia');
const { olvidarTodasLasListas } = require('./avisos');
const sistema = require('./handlers/sistema');
const maestro = require('./handlers/maestro');
const zonas = require('./handlers/zonas');
const despacho = require('./handlers/despacho');
const opciones = require('./handlers/opciones');
const rutas = require('./handlers/rutas');
const usuarios = require('./handlers/usuarios');

// Cada módulo de handlers exporta registrar(definirEvento, servicios). Se irán agregando por etapa.
const MODULOS = [sistema, maestro, zonas, despacho, opciones, rutas, usuarios];

function registrarV2(io) {
    const nsp = io.of('/v2');
    // un cambio externo (versión actual, documentos nuevos) también invalida las listas en caché
    const vigia = crearVigia({ nsp, alDetectarCambio: olvidarTodasLasListas });
    const servicios = { io, nsp, vigia };

    nsp.on('connection', (socket) => {
        const definirEvento = crearRegistrador(socket, nsp);
        for (const modulo of MODULOS) modulo.registrar(definirEvento, servicios);
    });
    vigia.iniciar();
    return nsp;
}

module.exports = { registrarV2 };
