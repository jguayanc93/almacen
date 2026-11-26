// Pantallas maestro: arma las 3 listas (nuevos, tablero de control, checking) listas para mostrar.
const { listasMaestro, rutasDeDocumentosSinChecking } = require('../repositorios/maestro.repo');
const { documentosRetirados } = require('../repositorios/retiro.repo');
const { resolverRuta, rutasPorDocumento } = require('./rutas');
const { separarZonas, formatearHora, tipoComprobante } = require('../utils/formato');
const { ErrorApp } = require('../utils/errores');

// almacen (pantalla) -> parámetros del SP. Ventanilla no muestra ruta (se entrega en mostrador).
const ALMACENES = {
    ventanilla: { despacho: 0, codigoAlmacen: null, conRuta: false },
    principal: { despacho: 1, codigoAlmacen: '01', conRuta: true },
    mym: { despacho: 8, codigoAlmacen: '08', conRuta: true },
};
const SALIDAS = new Set(['G', 'L', 'P']);

// Si varias pantallas piden la misma lista casi a la vez (p.ej. tras un aviso de cambio),
// se reutiliza la misma consulta en vez de repetirla por cada operario.
const VIGENCIA_MS = 1500;
const recientes = new Map();

function validar(almacen, salida) {
    const conf = ALMACENES[almacen];
    if (!conf) throw new ErrorApp('Almacén no válido.', 'ALMACEN_INVALIDO');
    const s = almacen === 'ventanilla' ? 'G' : String(salida ?? '').toUpperCase();
    if (!SALIDAS.has(s)) throw new ErrorApp('Salida no válida.', 'SALIDA_INVALIDA');
    return { conf, salida: s };
}

async function construir(conf, salida) {
    const [todas, rutas, retirados] = await Promise.all([
        listasMaestro(conf.despacho, salida),
        conf.conRuta ? rutasDeDocumentosSinChecking(conf.codigoAlmacen) : [],
        documentosRetirados(),
    ]);
    // el SP no conoce los retirados (facturas anuladas): se quitan aquí
    const sinRetirados = (lista) => lista.filter((f) => !retirados.has(f.documento));
    const listas = { nuevos: sinRetirados(todas.nuevos), estados: sinRetirados(todas.estados), terminados: sinRetirados(todas.terminados) };
    const rutasDe = rutasPorDocumento(rutas);
    const clienteDe = new Map(listas.nuevos.map((f) => [f.documento, f.cliente]));

    return {
        conRuta: conf.conRuta,
        generado: new Date().toISOString(),
        nuevos: listas.nuevos.map((f) => ({
            documento: f.documento,
            tipo: tipoComprobante(f.documento),
            fecha: f.fecha,
            hora: formatearHora(f.hora),
            cliente: f.cliente,
            zonas: separarZonas(f.tip_zona),
            ruta: conf.conRuta ? resolverRuta(rutasDe.get(f.documento)) : null,
        })),
        estados: listas.estados.map((f) => ({
            documento: f.documento,
            cliente: clienteDe.get(f.documento) ?? '',
            estado: f.estado,
        })),
        checking: listas.terminados.map((f) => ({
            documento: f.documento,
            cliente: clienteDe.get(f.documento) ?? '',
            listo: Number(f.piking) === 1,
            zonas: separarZonas(f.tip_zona),
        })),
    };
}

/** Listas de una pantalla maestro. almacen: ventanilla | principal | mym; salida: G | L | P. */
function listarMaestro(almacen, salida) {
    const { conf, salida: s } = validar(almacen, salida);
    const clave = `${almacen}:${s}`;
    const previo = recientes.get(clave);
    if (previo && Date.now() - previo.desde < VIGENCIA_MS) return previo.promesa;

    const promesa = construir(conf, s).catch((err) => {
        recientes.delete(clave);
        throw err;
    });
    recientes.set(clave, { desde: Date.now(), promesa });
    return promesa;
}

/** Descarta las listas recientes (después de un cambio hecho desde la v2). */
function olvidarListas() {
    recientes.clear();
}

module.exports = { listarMaestro, olvidarListas };
