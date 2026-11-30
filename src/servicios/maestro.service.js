// Pantallas maestro (Ventanilla, Almacén Principal y M&M): UNA lista de los documentos sin checking, en
// orden de llegada, con el avance de cada zona y si ya se puede hacer el checking.
//
// Antes eran 3 tablas (nuevos, tablero de control y checking) que mostraban los mismos documentos de 3
// formas. El tablero mostraba solo el último paso registrado (p.ej. "PICKING INICIADO Z2"), que en un
// documento de varias zonas no dice cuál falta; aquí cada zona trae su propio paso y quién lo hizo.
// Se lee con un SELECT propio sobre las mismas tablas que las pantallas de zona (jc_documentos_maestro
// no se modifica: lo sigue usando la versión actual).
const { documentosMaestro, rutasDeDocumentosSinChecking } = require('../repositorios/maestro.repo');
const { resolverRuta, rutasPorDocumento } = require('./rutas');
const { formatearHora, tipoComprobante, nombreAlmacen } = require('../utils/formato');
const { CASILLAS, NOMBRES_CASILLAS } = require('../utils/zonas');
const { ErrorApp } = require('../utils/errores');

// almacen (pantalla) -> qué documentos lee. Ventanilla no muestra ruta (se entrega en mostrador).
const ALMACENES = {
    ventanilla: { codigoAlmacen: null, conRuta: false },
    principal: { codigoAlmacen: '01', conRuta: true },
    mym: { codigoAlmacen: '08', conRuta: true },
};
const SALIDAS = new Set(['G', 'L', 'P']);
// tbl01_api_programar.despacho -> salida abreviada (V Ventanilla, L Local, P Provincia)
const SALIDA_DE_DESPACHO = { 1: 'V', 3: 'L', 4: 'P' };
// M&M trabaja cada documento como una sola zona (ver utils/zonas.js)
const ALMACEN_ZONA_UNICA = '08';

const n = (valor) => Number(valor) || 0;
const unicos = (lista) => [...new Set(lista.map((x) => String(x ?? '').trim()).filter(Boolean))];

// Pasos de una zona, en orden
const PASOS = ['imprimir', 'impreso', 'picking', 'confirmado'];

/** Paso de una casilla: imprimir → impreso → picking (imp = 2, pick = 1) → confirmado (conf = 1). */
function pasoDeCasilla(c) {
    if (n(c.conf) === 1) return 'confirmado';
    if (n(c.pick) >= 1 || n(c.imp) === 2) return 'picking';
    if (n(c.imp) === 1) return 'impreso';
    return 'imprimir';
}

/** Quién hizo el paso: el que imprimió (impreso) o el que pickeó (picking / confirmado). */
function usuariosDelPaso(casillas, paso) {
    if (paso === 'imprimir') return '';
    const campo = paso === 'impreso' ? 'impUsr' : 'pickUsr';
    return unicos(casillas.map((c) => c[campo] || c.impUsr)).join(', ');
}

/**
 * Avance por zona del documento. Principal: una entrada por zona marcada. M&M: una sola "Zona única"
 * (sus acciones se aplican a todas las casillas a la vez) con el paso más atrasado.
 */
function zonasDelDocumento(doc) {
    const marcadas = NOMBRES_CASILLAS.filter((nombre) => n(doc.casillas[nombre].marcada) === 1);
    if (!marcadas.length) return [];
    if (parseInt(doc.almacen, 10) === parseInt(ALMACEN_ZONA_UNICA, 10)) {
        const casillas = marcadas.map((nombre) => doc.casillas[nombre]);
        const paso = PASOS[Math.min(...casillas.map((c) => PASOS.indexOf(pasoDeCasilla(c))))];
        const delPaso = casillas.filter((c) => pasoDeCasilla(c) === paso);
        return [{ id: 'unica', nombre: 'Zona única', paso, usuario: usuariosDelPaso(delPaso, paso) }];
    }
    return marcadas.map((nombre) => {
        const c = doc.casillas[nombre];
        const paso = pasoDeCasilla(c);
        return { id: nombre, nombre: CASILLAS[nombre].nombre, paso, usuario: usuariosDelPaso([c], paso) };
    });
}

/** listo (se puede hacer el checking) | sin-empezar (ninguna zona impresa) | en-proceso. */
function etapaDelDocumento(doc, zonas) {
    if (n(doc.piking) === 1) return 'listo';
    return zonas.every((z) => z.paso === 'imprimir') ? 'sin-empezar' : 'en-proceso';
}

// Si varias pantallas piden la misma lista casi a la vez (p.ej. tras un aviso de cambio),
// se reutiliza la misma consulta en vez de repetirla por cada operario.
const VIGENCIA_MS = 1500;
const recientes = new Map();

function validar(almacen, salida) {
    const conf = ALMACENES[almacen];
    if (!conf) throw new ErrorApp('Almacén no válido.', 'ALMACEN_INVALIDO');
    // la pantalla solo usa General; Local y Provincia se siguen aceptando (subconjuntos de General)
    const s = almacen === 'ventanilla' ? 'G' : String(salida ?? '').toUpperCase();
    if (!SALIDAS.has(s)) throw new ErrorApp('Salida no válida.', 'SALIDA_INVALIDA');
    return { conf, salida: s };
}

async function construir(conf, salida) {
    const [documentos, rutas] = await Promise.all([
        documentosMaestro(conf, salida),
        conf.conRuta ? rutasDeDocumentosSinChecking(conf.codigoAlmacen) : [],
    ]);
    const rutasDe = rutasPorDocumento(rutas);

    return {
        conRuta: conf.conRuta,
        generado: new Date().toISOString(),
        documentos: documentos.map((doc) => {
            const zonas = zonasDelDocumento(doc);
            const salidaDoc = SALIDA_DE_DESPACHO[n(doc.despacho)] ?? '?';
            return {
                documento: doc.documento,
                tipo: tipoComprobante(doc.documento),
                fecha: doc.fecha,
                hora: formatearHora(doc.hora),
                cliente: doc.cliente,
                salida: salidaDoc,
                almacen: nombreAlmacen(doc.almacen),
                // la ruta solo sirve para los de Local (Provincia sale por transportista, Ventanilla por mostrador)
                ruta: conf.conRuta && salidaDoc === 'L' ? resolverRuta(rutasDe.get(doc.documento)) : null,
                zonas,
                etapa: etapaDelDocumento(doc, zonas),
                confirmadas: zonas.filter((z) => z.paso === 'confirmado').length,
            };
        }),
    };
}

/** Lista de una pantalla maestro. almacen: ventanilla | principal | mym; salida: G | L | P. */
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

module.exports = { listarMaestro, olvidarListas, pasoDeCasilla, zonasDelDocumento };
