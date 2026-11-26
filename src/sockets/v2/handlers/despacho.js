// Eventos de las pantallas de Despacho (Principal / M&M × Local / Provincia).
const servicio = require('../../../servicios/despacho.service');
const { documentoValido } = require('../../../utils/formato');
const { requiereClave } = require('../middlewares/auth');
const { avisarCambioDocumentos } = require('../avisos');

function registrar(definirEvento, servicios) {
    const datos = (payload) => ({
        documento: documentoValido(payload.documento), almacen: payload.almacen, salida: payload.salida,
    });
    const pantalla = (payload) => `${payload.almacen} ${payload.salida}`;

    // { almacen: 'principal'|'mym', salida: 'L'|'P' } -> { local, porLlegar, check, embalar, generado }
    definirEvento('despacho:listar', async ({ payload }) => servicio.listarDespacho(payload.almacen, payload.salida));

    // { documento, almacen, salida, clave } -> { documento }
    definirEvento('despacho:check', async ({ payload, usuario }) => {
        const r = await servicio.checkDespacho({ ...datos(payload), usuario });
        await avisarCambioDocumentos(servicios, `check de despacho ${r.documento} (${pantalla(payload)}) por ${usuario}`);
        return r;
    }, { middlewares: [requiereClave] });

    // { documento, almacen, salida, clave } -> { documento }
    definirEvento('despacho:embalar', async ({ payload, usuario }) => {
        const r = await servicio.embalar({ ...datos(payload), usuario });
        await avisarCambioDocumentos(servicios, `embalado ${r.documento} (${pantalla(payload)}) por ${usuario}`);
        return r;
    }, { middlewares: [requiereClave] });
}

module.exports = { registrar };
