// Acciones administrativas sobre un documento (solo administradores, ver requiereAdmin):
//  - Modificar despacho: el vendedor envió la factura con otra salida (p.ej. Local y era Ventanilla).
//  - Retirar: la factura se anuló (cliente o vendedor) después de programada, aunque ya se esté
//    trabajando. No se borra: queda RETIRADO y desaparece de todas las pantallas (ver retiro.repo.js).
// Ambas piden motivo y quedan en el registro de administración. No tocan nada del ERP.
const { enTransaccion } = require('../db/ejecutar');
const repo = require('../repositorios/administracion.repo');
const { marcarRetirado } = require('../repositorios/retiro.repo');
const { registrarAccion } = require('./registroAdmin');
const { SALIDA_DE_DESPACHO, NOMBRE_SALIDA } = require('./seguimiento.service');
const { ErrorApp, errorRetirado } = require('../utils/errores');

const DESPACHO_DE_SALIDA = { V: 1, L: 3, P: 4 };
const n = (valor) => Number(valor) || 0;

function motivoValido(motivo) {
    const texto = String(motivo ?? '').replace(/\s+/g, ' ').trim();
    if (texto.length < 5) throw new ErrorApp('Escriba el motivo (al menos 5 caracteres).', 'MOTIVO_REQUERIDO');
    if (texto.length > 200) throw new ErrorApp('El motivo no puede pasar de 200 caracteres.', 'MOTIVO_LARGO');
    return texto;
}

const enProceso = new Set();

/** Candado + transacción + lectura bloqueada del documento. */
async function conDocumento(documento, fn) {
    if (enProceso.has(documento)) {
        throw new ErrorApp(`${documento} ya se está procesando. Espere un momento.`, 'EN_PROCESO');
    }
    enProceso.add(documento);
    try {
        return await enTransaccion(async (tx) => {
            const doc = await repo.leerParaAdministrar(tx, documento);
            if (!doc) throw new ErrorApp(`No se encontró el documento ${documento}.`, 'NO_ENCONTRADO');
            return fn(tx, doc);
        });
    } finally {
        enProceso.delete(documento);
    }
}

/** Cambia la salida: V (Ventanilla) | L (Local) | P (Provincia). Se puede hasta antes de embalar. */
async function cambiarSalida({ documento, salida, motivo, usuario }) {
    const nueva = String(salida ?? '').toUpperCase();
    if (!DESPACHO_DE_SALIDA[nueva]) throw new ErrorApp('Elija la nueva salida: Ventanilla, Local o Provincia.', 'SALIDA_INVALIDA');
    const textoMotivo = motivoValido(motivo);

    const resultado = await conDocumento(documento, async (tx, doc) => {
        if (n(doc.retirado) === 1) throw errorRetirado(documento);
        if (n(doc.embalado) === 1) {
            throw new ErrorApp(`${documento} ya fue embalado${doc.em_usr ? ` por ${doc.em_usr}` : ''}: ya no se puede cambiar su salida.`, 'YA_EMBALADO');
        }
        const actual = SALIDA_DE_DESPACHO[n(doc.despacho)] ?? String(doc.despacho);
        if (actual === nueva) throw new ErrorApp(`${documento} ya es de ${NOMBRE_SALIDA[nueva]}.`, 'MISMA_SALIDA');
        await repo.cambiarDespacho(tx, documento, DESPACHO_DE_SALIDA[nueva]);
        return { documento, de: actual, a: nueva };
    });
    await registrarAccion({ accion: 'cambiar-salida', usuario, documento, de: resultado.de, a: resultado.a, motivo: textoMotivo });
    return { ...resultado, motivo: textoMotivo };
}

/** Retira el documento (factura anulada). `confirmacion` debe repetir el número del documento. */
async function retirarDocumento({ documento, motivo, confirmacion, usuario }) {
    const textoMotivo = motivoValido(motivo);
    if (String(confirmacion ?? '').trim().toUpperCase() !== documento) {
        throw new ErrorApp(`Para confirmar, escriba el número del documento (${documento}).`, 'CONFIRMACION_INCORRECTA');
    }
    const resultado = await conDocumento(documento, async (tx, doc) => {
        if (n(doc.retirado) === 1) throw new ErrorApp(`${documento} ya estaba retirado.`, 'YA_RETIRADO');
        await marcarRetirado(tx, documento);
        return { documento, estadoAnterior: doc.estado ?? null };
    });
    await registrarAccion({ accion: 'retirar', usuario, documento, motivo: textoMotivo, estadoAnterior: resultado.estadoAnterior });
    return { ...resultado, motivo: textoMotivo };
}

module.exports = { cambiarSalida, retirarDocumento };
