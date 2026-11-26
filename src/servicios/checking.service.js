// Checking de un documento desde la pantalla maestro.
//
// Diferencias con la versión actual (mismo SP, mismos pasos):
//  - todo en una transacción: o se aplican todos los pasos o ninguno (antes podía quedar a medias);
//  - el servidor verifica en la BD que el documento esté listo y sin checking (antes confiaba en el navegador);
//  - un mismo documento no se procesa dos veces a la vez (doble clic / dos operarios);
//  - el registro ('1' / '8') sale del almacén del documento en la BD. Así Ventanilla también registra
//    usuario y estado CHECKING TERMINADO (antes llegaba vacío y no se registraba).
const { enTransaccion } = require('../db/ejecutar');
const { leerParaChecking, usuarioDelChecking, aplicarChecking } = require('../repositorios/checking.repo');
const { separarZonas } = require('../utils/formato');
const { ErrorApp, errorRetirado } = require('../utils/errores');

// almacén del documento -> valor que espera jc_documentos_estado_check (nivel 2)
const IDENTIFICADOR_ALMACEN = { 1: '1', 8: '8' };

const enProceso = new Set();

/** Verifica el documento (ya bloqueado en la transacción) y devuelve los datos para el checking. */
async function prepararChecking(tx, documento) {
    const doc = await leerParaChecking(tx, documento);
    if (!doc) throw new ErrorApp(`No se encontró el documento ${documento}.`, 'NO_ENCONTRADO');
    if (Number(doc.retirado) === 1) throw errorRetirado(documento);

    if (Number(doc.cheking) === 1) {
        const usuario = await usuarioDelChecking(tx, documento);
        throw new ErrorApp(
            `El checking de ${documento} ya fue registrado${usuario ? ` por ${usuario}` : ''}.`, 'YA_CHECKEADO');
    }
    if (Number(doc.piking) !== 1) {
        throw new ErrorApp(`${documento} aún tiene zonas sin confirmar.`, 'FALTAN_ZONAS');
    }
    const identificador = IDENTIFICADOR_ALMACEN[parseInt(doc.almacen, 10)];
    if (!identificador) {
        throw new ErrorApp(`El documento tiene un almacén desconocido (${doc.almacen}).`, 'ALMACEN_DESCONOCIDO');
    }
    return { doc, identificador, zonas: separarZonas(doc.tip_zona) };
}

/**
 * @returns {{ documento, usuario, aDespacho: boolean }} aDespacho = false para Ventanilla (se entrega en mostrador)
 */
async function hacerChecking({ documento, usuario }) {
    if (enProceso.has(documento)) {
        throw new ErrorApp(`${documento} ya se está procesando. Espere un momento.`, 'EN_PROCESO');
    }
    enProceso.add(documento);
    try {
        return await enTransaccion(async (tx) => {
            const { doc, identificador, zonas } = await prepararChecking(tx, documento);
            await aplicarChecking(tx, { documento, zonas, identificador, usuario });
            return { documento, usuario, aDespacho: Number(doc.despacho) !== 1 };
        });
    } finally {
        enProceso.delete(documento);
    }
}

module.exports = { hacerChecking, prepararChecking };
