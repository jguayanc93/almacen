// Eventos de Opciones: buscar documento (seguimiento), modificar despacho y retirar documento.
const seguimiento = require('../../../servicios/seguimiento.service');
const administracion = require('../../../servicios/administracion.service');
const { documentoValido } = require('../../../utils/formato');
const { requiereClave, requiereAdmin } = require('../middlewares/auth');
const { avisarCambioDocumentos } = require('../avisos');

const SOLO_ADMIN = { middlewares: [requiereClave, requiereAdmin] };

function registrar(definirEvento, servicios) {
    // { texto } -> { resultados, hayMas }
    definirEvento('documento:buscar', async ({ payload }) => seguimiento.buscar(payload.texto));

    // { documento } -> recorrido completo del documento
    definirEvento('documento:seguimiento', async ({ payload }) => seguimiento.seguimientoDocumento(documentoValido(payload.documento)));

    // { documento, salida: 'V'|'L'|'P', motivo, clave } -> { documento, de, a }  (solo administradores)
    definirEvento('documento:cambiarSalida', async ({ payload, usuario }) => {
        const r = await administracion.cambiarSalida({
            documento: documentoValido(payload.documento), salida: payload.salida, motivo: payload.motivo, usuario,
        });
        await avisarCambioDocumentos(servicios, `salida de ${r.documento} cambiada de ${r.de} a ${r.a} por ${usuario} (${r.motivo})`);
        return { documento: r.documento, de: r.de, a: r.a };
    }, SOLO_ADMIN);

    // { documento, motivo, confirmacion, clave } -> { documento }  (solo administradores)
    definirEvento('documento:retirar', async ({ payload, usuario }) => {
        const r = await administracion.retirarDocumento({
            documento: documentoValido(payload.documento), motivo: payload.motivo, confirmacion: payload.confirmacion, usuario,
        });
        await avisarCambioDocumentos(servicios, `retirado ${r.documento} por ${usuario} (${r.motivo})`);
        return { documento: r.documento };
    }, SOLO_ADMIN);
}

module.exports = { registrar };
