// Detalle de un documento: cabecera, destino, ruta y artículos.
const { cabeceraDocumento, itemsDocumento, rutasDeDocumento } = require('../repositorios/documento.repo');
const { resolverRuta } = require('./rutas');
const { separarZonas, formatearHora, tipoComprobante, nombreDespacho, nombreAlmacen } = require('../utils/formato');
const { ErrorApp } = require('../utils/errores');

async function detalleDocumento(documento) {
    const [cabecera, items, rutas] = await Promise.all([
        cabeceraDocumento(documento),
        itemsDocumento(documento),
        rutasDeDocumento(documento),
    ]);
    if (!cabecera) throw new ErrorApp(`No se encontró el documento ${documento}.`, 'NO_ENCONTRADO');

    const esVentanilla = Number(cabecera.despacho) === 1;
    const conChecking = Number(cabecera.cheking) === 1;
    return {
        documento: cabecera.documento,
        tipo: tipoComprobante(cabecera.documento),
        cliente: cabecera.cliente,
        fecha: cabecera.fecha,
        hora: formatearHora(cabecera.hora),
        despacho: nombreDespacho(cabecera.despacho),
        almacen: nombreAlmacen(cabecera.almacen),
        zonas: separarZonas(cabecera.tip_zona),
        estado: cabecera.estado ?? null,
        retirado: Number(cabecera.retirado) === 1,
        conChecking,
        listoParaChecking: !conChecking && Number(cabecera.piking) === 1,
        ruta: esVentanilla ? null : resolverRuta(rutas),
        destino: cabecera.destino,
        departamento: cabecera.nomdep,
        provincia: cabecera.nompro,
        transportista: cabecera.nomtra,
        ejecutivo: cabecera.nom_ejecutivo,
        observacion: cabecera.observ,
        items: items.map((i) => ({ descripcion: i.descripcion, cantidad: i.cantidad })),
    };
}

module.exports = { detalleDocumento };
