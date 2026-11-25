// Registro uniforme de eventos v2.
// Contrato: el cliente emite (evento, payload: objeto, ack) y recibe { ok: true, data } o { ok: false, error: { codigo, mensaje } }.
const { errorPublico } = require('./middlewares/errores');

/**
 * @param {import('socket.io').Socket} socket
 * @param {import('socket.io').Namespace} nsp
 */
function crearRegistrador(socket, nsp) {
    /**
     * @param {string} nombre        nombre del evento, formato "dominio:accion"
     * @param {(ctx) => Promise<any>} handler  devuelve los datos que recibirá el cliente
     * @param {{ middlewares?: Array<(ctx) => Promise<void>> }} [opciones]
     */
    return function definirEvento(nombre, handler, { middlewares = [] } = {}) {
        socket.on(nombre, async (payload, ack) => {
            // Permite emitir sin payload: socket.emit('x', ack)
            if (typeof payload === 'function') { ack = payload; payload = {}; }
            const responder = typeof ack === 'function' ? ack : () => {};
            const ctx = {
                socket,
                nsp,
                payload: payload && typeof payload === 'object' ? { ...payload } : {},
                usuario: null,
            };
            try {
                for (const middleware of middlewares) await middleware(ctx);
                const data = await handler(ctx);
                responder({ ok: true, data: data ?? null });
            } catch (err) {
                const publico = errorPublico(err);
                // Nunca registrar el payload: puede contener la clave
                if (publico.codigo === 'ERROR_INTERNO') console.error(`[v2] ${nombre}:`, err);
                responder({ ok: false, error: publico });
            }
        });
    };
}

module.exports = { crearRegistrador };
