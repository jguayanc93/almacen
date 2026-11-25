// Eventos de las pantallas maestro (Ventanilla, Almacén Principal, M&M).
const { listarMaestro, olvidarListas } = require('../../../servicios/maestro.service');
const { detalleDocumento } = require('../../../servicios/documento.service');
const { hacerChecking } = require('../../../servicios/checking.service');
const { documentoValido } = require('../../../utils/formato');
const { requiereClave } = require('../middlewares/auth');
const { avisarCambioDocumentos } = require('../avisos');

function registrar(definirEvento, { io, vigia }) {
    // { almacen: 'ventanilla'|'principal'|'mym', salida: 'G'|'L'|'P' } -> { nuevos, estados, checking, conRuta, generado }
    definirEvento('maestro:listar', async ({ payload }) => listarMaestro(payload.almacen, payload.salida));

    // { documento } -> cabecera, destino, ruta y artículos
    definirEvento('documento:detalle', async ({ payload }) => detalleDocumento(documentoValido(payload.documento)));

    // { documento, clave } -> { documento, usuario, aDespacho }
    definirEvento('maestro:checking', async ({ payload, usuario }) => {
        const resultado = await hacerChecking({ documento: documentoValido(payload.documento), usuario });
        console.log(`[v2] checking ${resultado.documento} registrado por ${usuario}`);
        olvidarListas();
        await avisarCambioDocumentos({ io, vigia });
        return resultado;
    }, { middlewares: [requiereClave] });
}

module.exports = { registrar };
