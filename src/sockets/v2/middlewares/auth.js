// Identificación del operario POR ACCIÓN: el cliente envía payload.clave en cada evento protegido.
const { buscarUsuarioPorClave } = require('../../../repositorios/usuarios.repo');
const { esAdministrador, hayAdministradores } = require('../../../utils/permisos');
const { ErrorApp } = require('./errores');

const MAX_INTENTOS = 5;
const VENTANA_MS = 60 * 1000;

function registrarFallo(socket) {
    const ahora = Date.now();
    const previos = (socket.data.fallosClave || []).filter((t) => ahora - t < VENTANA_MS);
    previos.push(ahora);
    socket.data.fallosClave = previos;
}

function bloqueado(socket) {
    const ahora = Date.now();
    const recientes = (socket.data.fallosClave || []).filter((t) => ahora - t < VENTANA_MS);
    return recientes.length >= MAX_INTENTOS;
}

/**
 * Middleware de evento: valida la clave, deja el nombre del usuario en ctx.usuario
 * y elimina la clave del payload para que nunca llegue a los handlers ni a los SPs.
 */
async function requiereClave(ctx) {
    const { socket, payload } = ctx;
    const clave = String(payload.clave ?? '').trim();
    delete payload.clave;

    if (bloqueado(socket)) {
        throw new ErrorApp('Demasiados intentos fallidos. Espere un minuto e intente de nuevo.', 'CLAVE_BLOQUEADA');
    }
    if (!clave) {
        throw new ErrorApp('Ingrese su número de trabajador.', 'CLAVE_REQUERIDA');
    }

    const usuario = await buscarUsuarioPorClave(clave);
    if (!usuario) {
        registrarFallo(socket);
        throw new ErrorApp('Número de trabajador no válido.', 'CLAVE_INVALIDA');
    }
    ctx.usuario = usuario;
}

/**
 * Middleware de evento para las opciones administrativas. Va DESPUÉS de requiereClave:
 * la clave identifica al operario y aquí se verifica que sea administrador.
 */
async function requiereAdmin(ctx) {
    if (!ctx.usuario) throw new ErrorApp('Ingrese su número de trabajador.', 'CLAVE_REQUERIDA');
    if (!hayAdministradores()) {
        throw new ErrorApp('No hay administradores configurados (ADMINISTRADORES en el archivo .env).', 'SIN_ADMINISTRADORES');
    }
    if (!esAdministrador(ctx.usuario)) {
        throw new ErrorApp(`Solo un administrador puede hacer esta acción (${ctx.usuario} no lo es).`, 'SOLO_ADMINISTRADORES');
    }
}

module.exports = { requiereClave, requiereAdmin };
