// Comunicación con el servidor: cada evento devuelve una promesa con los datos o un ErrorApi.
import { socket } from './socket.js';
import { pedirClave } from './ui/modalClave.js';

export class ErrorApi extends Error {
    constructor(mensaje, codigo = 'ERROR') {
        super(mensaje);
        this.name = 'ErrorApi';
        this.codigo = codigo;
    }
}

const TIMEOUT_MS = 15000;

/** Emite un evento v2 y espera la respuesta { ok, data | error }. */
export async function pedir(evento, payload = {}, { timeout = TIMEOUT_MS } = {}) {
    if (!socket.connected) {
        throw new ErrorApi('Sin conexión con el servidor.', 'SIN_CONEXION');
    }
    let respuesta;
    try {
        respuesta = await socket.timeout(timeout).emitWithAck(evento, payload);
    } catch {
        throw new ErrorApi('El servidor no respondió a tiempo. Intente nuevamente.', 'TIMEOUT');
    }
    if (!respuesta || !respuesta.ok) {
        const error = respuesta?.error ?? {};
        throw new ErrorApi(error.mensaje ?? 'Error desconocido.', error.codigo);
    }
    return respuesta.data;
}

const CODIGOS_CLAVE = new Set(['CLAVE_INVALIDA', 'CLAVE_REQUERIDA']);

/**
 * Acción que requiere identificar al operario: abre el modal de clave,
 * reintenta mientras la clave sea inválida y lanza ErrorApi('CANCELADO') si el operario cancela.
 */
export async function pedirConClave(evento, payload = {}, { titulo, descripcion } = {}) {
    let error = null;
    for (;;) {
        const clave = await pedirClave({ titulo, descripcion, error });
        if (clave === null) throw new ErrorApi('Acción cancelada.', 'CANCELADO');
        try {
            return await pedir(evento, { ...payload, clave });
        } catch (e) {
            if (!CODIGOS_CLAVE.has(e.codigo)) throw e;
            error = e.message;
        }
    }
}
