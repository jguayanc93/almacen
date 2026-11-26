// Eventos de las pantallas de zona (Zona 1, 2, 3, Desconocido y M&M · Zona única).
const servicio = require('../../../servicios/zonas.service');
const { olvidarListas } = require('../../../servicios/maestro.service');
const { documentoValido } = require('../../../utils/formato');
const { requiereClave } = require('../middlewares/auth');
const { avisarCambioDocumentos } = require('../avisos');

function registrar(definirEvento, { io, vigia }) {
    /** Tras un cambio: listas frescas y aviso a las pantallas de las dos versiones. */
    async function cambio(texto) {
        console.log(`[v2] ${texto}`);
        olvidarListas();
        servicio.olvidarListasZonas();
        await avisarCambioDocumentos({ io, vigia });
    }

    const datos = (payload) => ({ documento: documentoValido(payload.documento), zona: payload.zona });

    // { zona } -> { titulo, imprimir, impresos, picking, generado }
    definirEvento('zona:listar', async ({ payload }) => servicio.listarZona(payload.zona));

    // { documento, zona, clave } -> { documento, hoja }
    definirEvento('zona:imprimir', async ({ payload, usuario }) => {
        const r = await servicio.imprimir({ ...datos(payload), usuario });
        await cambio(`impreso ${r.documento} (${payload.zona}) por ${usuario}`);
        return r;
    }, { middlewares: [requiereClave] });

    // { documento, zona } -> { documento, hoja }   (no cambia datos: no pide clave)
    definirEvento('zona:reimprimir', async ({ payload }) => servicio.reimprimir(datos(payload)));

    // { documento, zona, clave } -> { documento }
    definirEvento('zona:picking', async ({ payload, usuario }) => {
        const r = await servicio.iniciarPicking({ ...datos(payload), usuario });
        await cambio(`picking ${r.documento} (${payload.zona}) por ${usuario}`);
        return r;
    }, { middlewares: [requiereClave] });

    // { documento, zona, clave } -> { documento, completo }
    // El SP no guarda quién confirma: queda registrado en el log del servidor.
    definirEvento('zona:confirmar', async ({ payload, usuario }) => {
        const r = await servicio.confirmarPicking(datos(payload));
        await cambio(`confirmado ${r.documento} (${payload.zona}) por ${usuario}${r.completo ? ' · listo para checking' : ''}`);
        return r;
    }, { middlewares: [requiereClave] });
}

module.exports = { registrar };
