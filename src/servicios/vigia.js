// Vigía de cambios para las pantallas de la v2 (maestros, zonas y despacho).
//
// Mientras convivan las dos versiones, lo que se hace en la versión actual (imprimir, pickear,
// confirmar, checking) y los documentos nuevos que programa el sistema externo no avisan a la v2.
// En vez de que cada navegador consulte la BD cada pocos segundos, el servidor revisa UNA huella
// liviana cada 5 s (solo si hay alguien mirando una de estas pantallas) y avisa
// 'documentos:actualizado' cuando cambia. Sin huella previa (recién entra alguien tras un rato sin
// nadie, o la BD falló) no se sabe si algo cambió entre medio: se avisa igual.
const { huellaDocumentos } = require('../repositorios/maestro.repo');

const ROOMS_VIGILADAS = [
    'ZONA VENTANILLA', 'ZONA PRINCIPAL', 'ZONA MYM', // maestros
    'ZONA Z1', 'ZONA Z2', 'ZONA Z3', 'ZONA desconocido', 'ZONA MYM UNICA', // zonas
    'ZONA DESPACHO', // despacho
    'ZONA OPCIONES', // buscar documento, rutas de clientes, usuarios
];
const EVENTO = 'documentos:actualizado';

/**
 * @param {{ nsp: import('socket.io').Namespace, intervaloMs?: number, obtenerHuella?: () => Promise<string>,
 *           alDetectarCambio?: () => void }} opciones
 *   alDetectarCambio: se llama antes de avisar un cambio externo (p.ej. descartar listas en caché)
 */
function crearVigia({ nsp, intervaloMs = 5000, obtenerHuella = huellaDocumentos, alDetectarCambio = () => {} }) {
    let ultima = null;
    let revisando = false;
    let temporizador = null;
    let errorAvisado = false;

    const hayOyentes = () => ROOMS_VIGILADAS.some((room) => (nsp.adapter.rooms.get(room)?.size ?? 0) > 0);
    const avisar = () => nsp.to(ROOMS_VIGILADAS).emit(EVENTO);

    async function revisar() {
        if (revisando) return;
        if (!hayOyentes()) {
            ultima = null; // al volver alguien, se toma una huella nueva como punto de partida
            return;
        }
        revisando = true;
        try {
            const huella = await obtenerHuella();
            if (huella !== ultima) {
                alDetectarCambio();
                avisar();
            }
            ultima = huella;
            errorAvisado = false;
        } catch (err) {
            if (!errorAvisado) console.error('[v2] vigía: no se pudo revisar cambios:', err.message);
            errorAvisado = true;
        } finally {
            revisando = false;
        }
    }

    /** Tras un cambio hecho desde la v2: avisa de inmediato y actualiza la huella para no avisar dos veces. */
    async function cambioPropio() {
        avisar();
        try {
            ultima = await obtenerHuella();
        } catch {
            ultima = null;
        }
    }

    function iniciar() {
        if (temporizador) return;
        temporizador = setInterval(revisar, intervaloMs);
        temporizador.unref?.();
    }

    function detener() {
        clearInterval(temporizador);
        temporizador = null;
    }

    return { iniciar, detener, revisar, cambioPropio, EVENTO };
}

module.exports = { crearVigia, ROOMS_VIGILADAS, EVENTO };
