// Pantallas de zona: Por imprimir → Impresos → En picking, y la hoja de picking.
//
// Diferencias con la versión actual (mismos SP, solo su nivel 1):
//  - cada acción verifica en la BD el paso anterior y que el documento sea de la zona (los SP no lo hacen);
//  - todo en una transacción y un documento no se procesa dos veces a la vez;
//  - imprimir arma la hoja ANTES de marcar: si falla, no queda marcado como impreso; y se puede reimprimir;
//  - "Por imprimir" no muestra documentos con checking y cada pantalla muestra solo su almacén;
//  - confirmar pide el número de trabajador.
const { enTransaccion } = require('../db/ejecutar');
const repo = require('../repositorios/zonas.repo');
const tiempos = require('../repositorios/tiempos.repo');
const { cabeceraDocumento } = require('../repositorios/documento.repo');
const { CASILLAS, pantallaZona, casillasEnPantalla } = require('../utils/zonas');
const { formatearHora, tipoComprobante, nombreDespacho, nombreAlmacen } = require('../utils/formato');
const { ErrorApp, errorRetirado } = require('../utils/errores');

const n = (valor) => Number(valor) || 0;
const unicos = (lista) => [...new Set(lista.filter(Boolean))];

// ---------- Estado de un documento en una pantalla ----------

/**
 * Etapa del documento en la pantalla según sus casillas:
 *  - 'imprimir'  alguna casilla sin imprimir
 *  - 'impreso'   todas impresas y alguna sin picking
 *  - 'picking'   todas en picking: se confirma, o espera otras zonas / el checking
 */
function etapaEnPantalla(doc, casillas) {
    const c = casillas.map((nombre) => doc.casillas[nombre]);
    if (c.some((x) => n(x.imp) === 0)) return 'imprimir';
    if (c.some((x) => n(x.pick) === 0)) return 'impreso';
    return 'picking';
}

function accionPicking(doc, casillas) {
    if (casillas.some((nombre) => n(doc.casillas[nombre].conf) === 0)) return 'confirmar';
    return n(doc.cantidad_conf) < n(doc.cantidad_pick) ? 'esperando-otras' : 'esperando-checking';
}

function filaBase(doc, casillas) {
    return {
        documento: doc.documento,
        tipo: tipoComprobante(doc.documento),
        cliente: doc.cliente,
        fecha: doc.fecha,
        hora: formatearHora(doc.hora),
        despacho: nombreDespacho(doc.despacho),
        impresoPor: unicos(casillas.map((c) => doc.casillas[c].impUsr)).join(', '),
        pickeadoPor: unicos(casillas.map((c) => doc.casillas[c].pickUsr)).join(', '),
        avance: { confirmadas: n(doc.cantidad_conf), total: n(doc.cantidad_pick) },
    };
}

// ---------- Listas ----------

const VIGENCIA_MS = 1500;
const recientes = new Map();

async function construirListas(pantalla) {
    const documentos = await repo.documentosDeAlmacen(pantalla.almacen);
    const listas = { imprimir: [], impresos: [], picking: [] };
    for (const doc of documentos) {
        const casillas = casillasEnPantalla(pantalla, doc);
        if (!casillas.length) continue;
        const fila = filaBase(doc, casillas);
        const etapa = etapaEnPantalla(doc, casillas);
        if (etapa === 'imprimir') listas.imprimir.push(fila);
        else if (etapa === 'impreso') listas.impresos.push(fila);
        else listas.picking.push({ ...fila, accion: accionPicking(doc, casillas) });
    }
    return { titulo: pantalla.titulo, generado: new Date().toISOString(), ...listas };
}

/** Listas de una pantalla de zona: z1 | z2 | z3 | desconocido | mym. */
function listarZona(zona) {
    const pantalla = pantallaZona(zona);
    const previo = recientes.get(zona);
    if (previo && Date.now() - previo.desde < VIGENCIA_MS) return previo.promesa;
    const promesa = construirListas(pantalla).catch((err) => {
        recientes.delete(zona);
        throw err;
    });
    recientes.set(zona, { desde: Date.now(), promesa });
    return promesa;
}

function olvidarListasZonas() {
    recientes.clear();
}

// ---------- Hoja de picking ----------

const zonaDelMapa = (zona) => (String(zona ?? '').trim() || 'desconocido').toLowerCase();

/**
 * Datos de la hoja de picking: los artículos de las casillas de la pantalla (en M&M, todos).
 * Si el mapa producto→zona cambió desde que se programó y no queda ningún artículo de la zona,
 * se listan todos con un aviso (mejor que bloquear el trabajo).
 */
async function armarHoja({ pantalla, casillas, documento, impresoPor, reimpresion = false, tx }) {
    // dentro de una transacción las consultas van una tras otra (una sola conexión)
    const cabecera = await cabeceraDocumento(documento, { tx });
    const articulos = await repo.articulosConZona(documento, { tx });
    if (!cabecera) throw new ErrorApp(`No se encontró el documento ${documento}.`, 'NO_ENCONTRADO');
    if (!articulos.length) {
        throw new ErrorApp(`No se encontraron los artículos de ${documento}. No se marcó como impreso.`, 'SIN_ARTICULOS');
    }

    let elegidos = articulos;
    let aviso = null;
    if (pantalla.casillas) {
        const zonas = new Set(casillas.map((c) => zonaDelMapa(CASILLAS[c].mapa)));
        elegidos = articulos.filter((a) => zonas.has(zonaDelMapa(a.zona)));
        if (!elegidos.length) {
            elegidos = articulos;
            aviso = 'No se identificaron artículos de esta zona (el mapa de zonas cambió): se listan todos los del documento.';
        }
    }

    return {
        documento,
        tipo: tipoComprobante(documento),
        zona: pantalla.titulo,
        cliente: cabecera.cliente,
        fecha: cabecera.fecha,
        hora: formatearHora(cabecera.hora),
        despacho: nombreDespacho(cabecera.despacho),
        almacen: nombreAlmacen(cabecera.almacen),
        transportista: cabecera.nomtra,
        articulos: elegidos.map((a) => ({
            codigo: a.codi,
            partNumber: a.partNumber ?? '',
            codigoFabrica: a.codf ?? '',
            descripcion: a.descr,
            cantidad: a.cant,
            // (opción B, futuro) aquí irá la zona física de M&M para agrupar la hoja por secciones
            seccion: null,
        })),
        totalUnidades: elegidos.reduce((s, a) => s + (Number(a.cant) || 0), 0),
        totalArticulosDocumento: articulos.length,
        impresoPor,
        impresoEn: new Date().toISOString(),
        reimpresion,
        aviso,
    };
}

// ---------- Acciones ----------

// Candado por documento Y zona: frena el doble clic o a dos operarios de la MISMA zona, pero deja que zonas
// distintas trabajen el mismo documento a la vez (cada una su parte). No se pisan: las transacciones van de
// a una (enTransaccion) y cada una relee el documento bloqueado antes de cambiarlo.
const enProceso = new Set();

/** Ejecuta una acción sobre un documento: candado, transacción y verificaciones comunes. */
async function accion(documento, zona, fn) {
    const pantalla = pantallaZona(zona);
    const candado = `${documento}|${pantalla.id}`;
    if (enProceso.has(candado)) {
        throw new ErrorApp(`${documento} ya se está procesando. Espere un momento.`, 'EN_PROCESO');
    }
    enProceso.add(candado);
    try {
        return await enTransaccion(async (tx) => {
            const doc = await repo.leerDocumento(documento, { tx });
            const casillas = verificarDocumento(doc, documento, pantalla);
            return fn({ tx, doc, casillas, pantalla });
        });
    } finally {
        enProceso.delete(candado);
    }
}

function verificarDocumento(doc, documento, pantalla) {
    if (!doc) throw new ErrorApp(`No se encontró el documento ${documento}.`, 'NO_ENCONTRADO');
    if (n(doc.retirado) === 1) throw errorRetirado(documento);
    if (n(doc.cheking) === 1) throw new ErrorApp(`${documento} ya pasó el checking.`, 'YA_CHECKEADO');
    if (parseInt(doc.almacen, 10) !== parseInt(pantalla.almacen, 10)) {
        throw new ErrorApp(`${documento} no es de esta pantalla (almacén ${nombreAlmacen(doc.almacen)}).`, 'OTRO_ALMACEN');
    }
    const casillas = casillasEnPantalla(pantalla, doc);
    if (!casillas.length) throw new ErrorApp(`${documento} no tiene artículos de ${pantalla.titulo}.`, 'OTRA_ZONA');
    return casillas;
}

const quien = (doc, casillas, campo) => unicos(casillas.map((c) => doc.casillas[c][campo])).join(', ');

/** Imprimir: arma la hoja y recién entonces marca impreso. Devuelve la hoja para imprimir en el navegador. */
function imprimir({ documento, zona, usuario }) {
    return accion(documento, zona, async ({ tx, doc, casillas, pantalla }) => {
        const pendientes = casillas.filter((c) => n(doc.casillas[c].imp) === 0);
        if (!pendientes.length) {
            const por = quien(doc, casillas, 'impUsr');
            throw new ErrorApp(`${documento} ya fue impreso${por ? ` por ${por}` : ''}. Use "Reimprimir".`, 'YA_IMPRESO');
        }
        const hoja = await armarHoja({ pantalla, casillas, documento, impresoPor: usuario, tx });
        for (const casilla of pendientes) await repo.marcarImpreso(tx, documento, casilla, usuario);
        await tiempos.dejarUnaFila(tx, documento); // el SP inserta una fila de tiempos por cada impresión
        return { documento, hoja };
    });
}

/** Reimprimir: solo vuelve a armar la hoja (no toca la BD). */
async function reimprimir({ documento, zona }) {
    const pantalla = pantallaZona(zona);
    const doc = await repo.leerDocumento(documento);
    const casillas = verificarDocumento(doc, documento, pantalla);
    if (casillas.some((c) => n(doc.casillas[c].imp) === 0)) {
        throw new ErrorApp(`${documento} todavía no se imprimió. Use "Imprimir".`, 'NO_IMPRESO');
    }
    const hoja = await armarHoja({
        pantalla, casillas, documento, impresoPor: quien(doc, casillas, 'impUsr'), reimpresion: true,
    });
    return { documento, hoja };
}

/** Picking: requiere la hoja impresa. */
function iniciarPicking({ documento, zona, usuario }) {
    return accion(documento, zona, async ({ tx, doc, casillas }) => {
        if (casillas.some((c) => n(doc.casillas[c].imp) === 0)) {
            throw new ErrorApp(`Primero imprima la hoja de picking de ${documento}.`, 'NO_IMPRESO');
        }
        const pendientes = casillas.filter((c) => n(doc.casillas[c].pick) === 0);
        if (!pendientes.length) {
            const por = quien(doc, casillas, 'pickUsr');
            throw new ErrorApp(`El picking de ${documento} ya fue iniciado${por ? ` por ${por}` : ''}.`, 'YA_EN_PICKING');
        }
        for (const casilla of pendientes) await repo.marcarPicking(tx, documento, casilla, usuario);
        return { documento };
    });
}

/** Confirmar: requiere el picking iniciado. Si era la última zona, deja el documento listo para checking. */
function confirmarPicking({ documento, zona }) {
    return accion(documento, zona, async ({ tx, doc, casillas }) => {
        if (casillas.some((c) => n(doc.casillas[c].pick) === 0)) {
            throw new ErrorApp(`El picking de ${documento} aún no se inició.`, 'SIN_PICKING');
        }
        const pendientes = casillas.filter((c) => n(doc.casillas[c].conf) === 0);
        if (!pendientes.length) throw new ErrorApp(`${documento} ya fue confirmado en esta zona.`, 'YA_CONFIRMADO');

        for (const casilla of pendientes) await repo.marcarConfirmado(tx, documento, casilla);
        const actualizado = await repo.leerDocumento(documento, { tx });
        const completo = n(actualizado.cantidad_pick) > 0 && n(actualizado.cantidad_conf) >= n(actualizado.cantidad_pick);
        if (completo) await repo.marcarPickingCompleto(tx, documento);
        return { documento, completo };
    });
}

module.exports = { listarZona, olvidarListasZonas, imprimir, reimprimir, iniciarPicking, confirmarPicking };
