// Convierte errores en respuestas seguras para el cliente.
const { ErrorApp } = require('../../../utils/errores');

const MENSAJE_INTERNO = 'Ocurrió un error en el servidor. Intente nuevamente.';

/** Convierte cualquier error en algo seguro para enviar al cliente. */
function errorPublico(err) {
    if (err instanceof ErrorApp) return { codigo: err.codigo, mensaje: err.message };
    return { codigo: 'ERROR_INTERNO', mensaje: MENSAJE_INTERNO };
}

module.exports = { ErrorApp, errorPublico };
