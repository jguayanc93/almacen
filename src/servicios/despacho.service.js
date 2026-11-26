// Despacho: el paso siguiente al almacén (Principal y M&M, Local y Provincia). Ahí los documentos
// llegan tras el checking, se les hace el check de despacho, se embalan y luego salen en los carros.
//
// Tablas: Por llegar (todo lo que sigue en el almacén, con su estado) → Check de despacho → Por embalar.
// Se agrupan como salen los carros: en Local por ruta (zona de tbl01_api_almacen_rutas), en Provincia
// por transportista.
//
// Diferencias con la versión actual (mismos SP, solo nivel 1):
//  - verificación previa en la BD (un documento embalado ya no puede volver a "Embalar");
//  - transacción y candado contra doble clic;
//  - tiempos bien registrados (ver tiempos.repo.js).
const { enTransaccion } = require('../db/ejecutar');
const repo = require('../repositorios/despacho.repo');
const tiempos = require('../repositorios/tiempos.repo');
const { resolverRuta, rutasPorDocumento } = require('./rutas');
const { separarZonas, formatearHora, tipoComprobante } = require('../utils/formato');
const { ErrorApp, errorRetirado } = require('../utils/errores');

const PANTALLAS = {
    'principal:L': { almacen: '01', alm: 1, despacho: 3, salida: 'L', local: true },
    'principal:P': { almacen: '01', alm: 1, despacho: 4, salida: 'P', local: false },
    'mym:L': { almacen: '08', alm: 8, despacho: 3, salida: 'L', local: true },
    'mym:P': { almacen: '08', alm: 8, despacho: 4, salida: 'P', local: false },
};

function pantallaDespacho(almacen, salida) {
    const pantalla = PANTALLAS[`${almacen}:${String(salida ?? '').toUpperCase()}`];
    if (!pantalla) throw new ErrorApp('Pantalla de despacho no válida.', 'DESPACHO_INVALIDO');
    return pantalla;
}

const n = (valor) => Number(valor) || 0;
const SIN_RUTA = 'Sin ruta asignada';
const SIN_TRANSPORTISTA = 'Sin transportista';

// ---------- Listas ----------

function grupoDe(pantalla, fila, ruta) {
    if (pantalla.local) {
        const zona = ruta?.asignada ? ruta.zona : '';
        return zona || SIN_RUTA;
    }
    return String(fila.nomtra ?? '').replace(/\s+/g, ' ').trim() || SIN_TRANSPORTISTA;
}

/** Orden: por grupo (los "Sin …" al final); en Local, dentro del grupo por referencia; luego por llegada. */
function ordenar(filas) {
    const peso = (g) => (g === SIN_RUTA || g === SIN_TRANSPORTISTA ? 1 : 0);
    return filas.sort((a, b) => peso(a.grupo) - peso(b.grupo)
        || a.grupo.localeCompare(b.grupo, 'es')
        || (a.ruta?.referencia ?? '').localeCompare(b.ruta?.referencia ?? '', 'es')
        || a.orden - b.orden);
}

const VIGENCIA_MS = 1500;
const recientes = new Map();

async function construir(pantalla) {
    const [documentos, rutas] = await Promise.all([
        repo.documentosDespacho(pantalla.almacen, pantalla.despacho),
        pantalla.local ? repo.rutasDespacho(pantalla.almacen, pantalla.despacho) : [],
    ]);
    const rutasDe = rutasPorDocumento(rutas);
    const listas = { porLlegar: [], check: [], embalar: [] };

    for (const d of documentos) {
        const ruta = pantalla.local ? resolverRuta(rutasDe.get(d.documento)) : null;
        const fila = {
            documento: d.documento,
            tipo: tipoComprobante(d.documento),
            cliente: d.cliente,
            fecha: d.fecha,
            hora: formatearHora(d.hora),
            destino: d.destino,
            departamento: d.nomdep,
            provincia: d.nompro,
            transportista: d.nomtra,
            zonas: separarZonas(d.tip_zona),
            estado: d.estado,
            checkPor: d.check_usr,
            ruta,
            grupo: grupoDe(pantalla, d, ruta),
            orden: d.idprogramacion,
        };
        if (n(d.cheking) !== 1) listas.porLlegar.push(fila);
        else if (n(d.checkeado) === 0) listas.check.push(fila);
        else listas.embalar.push(fila);
    }
    for (const lista of Object.values(listas)) ordenar(lista);
    return { local: pantalla.local, generado: new Date().toISOString(), ...listas };
}

/** Listas de una pantalla de despacho. almacen: principal | mym; salida: L | P. */
function listarDespacho(almacen, salida) {
    const pantalla = pantallaDespacho(almacen, salida);
    const clave = `${pantalla.almacen}:${pantalla.salida}`;
    const previo = recientes.get(clave);
    if (previo && Date.now() - previo.desde < VIGENCIA_MS) return previo.promesa;
    const promesa = construir(pantalla).catch((err) => {
        recientes.delete(clave);
        throw err;
    });
    recientes.set(clave, { desde: Date.now(), promesa });
    return promesa;
}

function olvidarListasDespacho() {
    recientes.clear();
}

// ---------- Acciones ----------

const enProceso = new Set();

async function accion({ documento, almacen, salida }, fn) {
    const pantalla = pantallaDespacho(almacen, salida);
    if (enProceso.has(documento)) {
        throw new ErrorApp(`${documento} ya se está procesando. Espere un momento.`, 'EN_PROCESO');
    }
    enProceso.add(documento);
    try {
        return await enTransaccion(async (tx) => {
            const doc = await repo.leerParaDespacho(tx, documento);
            verificar(doc, documento, pantalla);
            return fn({ tx, doc, pantalla });
        });
    } finally {
        enProceso.delete(documento);
    }
}

function verificar(doc, documento, pantalla) {
    if (!doc) throw new ErrorApp(`No se encontró el documento ${documento}.`, 'NO_ENCONTRADO');
    if (n(doc.retirado) === 1) throw errorRetirado(documento);
    if (parseInt(doc.almacen, 10) !== pantalla.alm || n(doc.despacho) !== pantalla.despacho) {
        throw new ErrorApp(`${documento} no es de esta pantalla de despacho.`, 'OTRA_PANTALLA');
    }
    if (n(doc.cheking) !== 1) {
        throw new ErrorApp(`${documento} aún no tiene el checking del almacén.`, 'FALTA_CHECKING');
    }
    if (n(doc.embalado) === 1 || n(doc.checkeado) === 2) {
        throw new ErrorApp(`${documento} ya fue embalado${doc.em_usr ? ` por ${doc.em_usr}` : ''}.`, 'YA_EMBALADO');
    }
}

/** Check de despacho: el documento llegó del almacén y fue revisado. */
function checkDespacho({ documento, almacen, salida, usuario }) {
    return accion({ documento, almacen, salida }, async ({ tx, doc, pantalla }) => {
        if (n(doc.checkeado) === 1) {
            throw new ErrorApp(`${documento} ya tiene check de despacho${doc.check_usr ? ` de ${doc.check_usr}` : ''}.`, 'YA_CHECK');
        }
        const checkingPrevio = await tiempos.checkingDeAlmacen(tx, documento);
        await repo.marcarCheckDespacho(tx, { documento, alm: pantalla.alm, salida: pantalla.salida, usuario });
        await tiempos.registrarCheckDespacho(tx, documento, checkingPrevio);
        return { documento };
    });
}

/** Embalado: el documento queda listo para salir en el carro (sale de Despacho). */
function embalar({ documento, almacen, salida, usuario }) {
    return accion({ documento, almacen, salida }, async ({ tx, doc, pantalla }) => {
        if (n(doc.checkeado) !== 1) {
            throw new ErrorApp(`${documento} aún no tiene el check de despacho.`, 'FALTA_CHECK_DESPACHO');
        }
        await repo.marcarEmbalado(tx, { documento, alm: pantalla.alm, salida: pantalla.salida, usuario });
        await tiempos.registrarEmbalado(tx, documento);
        return { documento };
    });
}

module.exports = { listarDespacho, olvidarListasDespacho, checkDespacho, embalar };
