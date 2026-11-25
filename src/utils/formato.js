// Normalización de los datos que devuelven los SP antes de enviarlos a la v2.
const { ErrorApp } = require('./errores');

const DESPACHO = { 1: 'Ventanilla', 3: 'Lima', 4: 'Provincia' };
const ALMACEN = { 1: 'Principal', 8: 'M&M' };

/** "desconocido,Z2" -> ['desconocido', 'Z2'] (valores tal como los usa la BD). */
function separarZonas(tipZona) {
    return String(tipZona ?? '').split(',').map((z) => z.trim()).filter(Boolean);
}

/** La BD guarda hora y minutos sin ceros ("9:5"): -> "09:05". */
function formatearHora(hora) {
    const [h = '', m = ''] = String(hora ?? '').split(':').map((p) => p.trim());
    if (!h) return '';
    return `${h.padStart(2, '0')}:${(m || '0').padStart(2, '0')}`;
}

/** Misma regla que la versión actual: la serie F008 es gratuita. */
function tipoComprobante(documento) {
    return String(documento ?? '').toUpperCase().startsWith('F008') ? 'Gratuita' : 'Factura';
}

function nombreDespacho(despacho) {
    return DESPACHO[Number(despacho)] ?? String(despacho ?? '');
}

/** '01' -> 'Principal', '08' -> 'M&M'. */
function nombreAlmacen(almacen) {
    return ALMACEN[parseInt(almacen, 10)] ?? String(almacen ?? '');
}

/** Valida el número de documento recibido del navegador (las consultas igual van parametrizadas). */
function documentoValido(valor) {
    const documento = String(valor ?? '').trim().toUpperCase();
    if (!/^[A-Z0-9][A-Z0-9-]{2,29}$/.test(documento)) {
        throw new ErrorApp('Número de documento no válido.', 'DOCUMENTO_INVALIDO');
    }
    return documento;
}

module.exports = { separarZonas, formatearHora, tipoComprobante, nombreDespacho, nombreAlmacen, documentoValido };
