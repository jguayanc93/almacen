// Eventos de "Rutas de clientes": solo con la pantalla abierta por un administrador (ver requiereAccesoAdmin).
const servicio = require('../../../servicios/rutasClientes.service');
const { documentoValido } = require('../../../utils/formato');
const { requiereAccesoAdmin } = require('../middlewares/auth');
const { avisarCambioDocumentos } = require('../avisos');

function registrar(definirEvento, servicios) {
    const ACCESO = { middlewares: [requiereAccesoAdmin('rutas-clientes')] };

    // { texto } -> { clientes: [{ codcli, nombre, direcciones, sinRuta }], hayMas }
    definirEvento('rutas:clientes', async ({ payload }) => servicio.buscarClientes(payload.texto), ACCESO);

    // { codcli } o { documento } -> { codcli, nombre, direcciones, factura }
    definirEvento('rutas:direcciones', async ({ payload }) => servicio.direccionesDeCliente({
        codcli: payload.codcli,
        documento: payload.documento ? documentoValido(payload.documento) : null,
    }), ACCESO);

    // -> { zonas, referencias } ya usadas, para sugerir
    definirEvento('rutas:sugerencias', async () => servicio.valoresUsados(), ACCESO);

    // { codcli, cambios: [{ dirid, zona, referencia }] } -> { codcli, guardadas }
    definirEvento('rutas:guardar', async ({ payload, usuario }) => {
        const r = await servicio.guardarRutas({ codcli: payload.codcli, cambios: payload.cambios, usuario });
        // la ruta agrupa Despacho Local y se ve en los maestros: se reagrupan solos
        if (r.guardadas) await avisarCambioDocumentos(servicios, `rutas de ${r.codcli}: ${r.guardadas} dirección(es) por ${usuario}`);
        return r;
    }, ACCESO);
}

module.exports = { registrar };
