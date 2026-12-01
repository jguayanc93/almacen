// Eventos de Opciones: entrar/salir de las pantallas de administrador, buscar documento (seguimiento),
// modificar despacho y retirar documento.
const seguimiento = require('../../../servicios/seguimiento.service');
const administracion = require('../../../servicios/administracion.service');
const { documentoValido } = require('../../../utils/formato');
const { requiereClave, requiereAdmin, requiereAccesoAdmin, abrirAccesoAdmin, cerrarAccesoAdmin } = require('../middlewares/auth');
const { avisarCambioDocumentos } = require('../avisos');

function registrar(definirEvento, servicios) {
    // { pantalla, clave } -> { usuario }  (solo administradores; un intento fallido cierra el acceso anterior)
    definirEvento('opciones:entrar', async ({ socket, payload, usuario }) => {
        abrirAccesoAdmin(socket, usuario, String(payload.pantalla ?? ''));
        console.log(`[v2] ${usuario} entró a Opciones · ${payload.pantalla}`);
        return { usuario };
    }, { middlewares: [async ({ socket }) => cerrarAccesoAdmin(socket), requiereClave, requiereAdmin] });

    // -> null  (al salir de la pantalla o cambiar de pestaña)
    definirEvento('opciones:salir', async ({ socket }) => { cerrarAccesoAdmin(socket); });

    // { texto } -> { resultados, hayMas }  (libre: Buscar documento es solo consulta)
    definirEvento('documento:buscar', async ({ payload }) => seguimiento.buscar(payload.texto));

    // { documento } -> recorrido completo del documento  (libre)
    definirEvento('documento:seguimiento', async ({ payload }) => seguimiento.seguimientoDocumento(documentoValido(payload.documento)));

    // { documento, salida: 'V'|'L'|'P', motivo } -> { documento, de, a }  (con acceso a "Modificar despacho")
    definirEvento('documento:cambiarSalida', async ({ payload, usuario }) => {
        const r = await administracion.cambiarSalida({
            documento: documentoValido(payload.documento), salida: payload.salida, motivo: payload.motivo, usuario,
        });
        await avisarCambioDocumentos(servicios, `salida de ${r.documento} cambiada de ${r.de} a ${r.a} por ${usuario} (${r.motivo})`);
        return { documento: r.documento, de: r.de, a: r.a };
    }, { middlewares: [requiereAccesoAdmin('modificar-despacho')] });

    // { documento, motivo, confirmacion } -> { documento }  (con acceso a "Retirar documento")
    definirEvento('documento:retirar', async ({ payload, usuario }) => {
        const r = await administracion.retirarDocumento({
            documento: documentoValido(payload.documento), motivo: payload.motivo, confirmacion: payload.confirmacion, usuario,
        });
        await avisarCambioDocumentos(servicios, `retirado ${r.documento} por ${usuario} (${r.motivo})`);
        return { documento: r.documento };
    }, { middlewares: [requiereAccesoAdmin('retirar-documento')] });
}

module.exports = { registrar };
