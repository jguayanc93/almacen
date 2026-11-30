// SQL de las pantallas de zona (imprimir → picking → confirmar). El maestro usa la misma lectura (seleccion).
// Las listas se leen con SELECT propios (los de jc_documentos_zonas no filtran almacén ni checking);
// las acciones usan los mismos SP que la versión actual, solo su nivel 1 (el que cambia datos).
const { sql, ejecutarSP, consulta } = require('../db/ejecutar');
const { CASILLAS, NOMBRES_CASILLAS } = require('../utils/zonas');
const { noRetirado, columnaRetirado } = require('./retiro.repo');

const parametroDocumento = (documento) => ({ documento: [sql.VarChar(255), documento] });

// Columnas de las 4 casillas con alias fijos: <casilla>__marcada / __imp / __imp_usr / __pick / __conf / __pick_usr
const COLUMNAS_CASILLAS = NOMBRES_CASILLAS.map((n) => {
    const c = CASILLAS[n];
    return `p.${c.bandera} as ${n}__marcada, i.${c.imp} as ${n}__imp, i.${c.usr} as ${n}__imp_usr,
            k.${c.pick} as ${n}__pick, k.${c.conf} as ${n}__conf, k.${c.usr} as ${n}__pick_usr`;
}).join(',\n');

function seleccion({ bloquear = false } = {}) {
    const bloqueo = bloquear ? ' with (updlock, rowlock)' : '';
    return `
        select p.idprogramacion, p.documento, p.cliente, p.despacho, p.almacen, p.tip_zona, p.piking, p.cheking,
               convert(varchar, p.fecha, 103) as fecha, concat(p.hora, ':', p.minutos) as hora,
               k.cantidad_pick, k.cantidad_conf, ${columnaRetirado('p')} as retirado,
               ${COLUMNAS_CASILLAS}
        from tbl01_api_programar p${bloqueo}
        inner join tbl01_api_almacen_documento_impreso i${bloqueo} on i.documento = p.documento
        inner join tbl01_api_almacen_documento_piking k${bloqueo} on k.documento = p.documento`;
}

/** Convierte la fila plana en { ...datos, casillas: { z1: { marcada, imp, impUsr, pick, conf, pickUsr }, ... } }. */
function agruparCasillas(fila) {
    const documento = {};
    const casillas = Object.fromEntries(NOMBRES_CASILLAS.map((n) => [n, {}]));
    const nombres = { marcada: 'marcada', imp: 'imp', imp_usr: 'impUsr', pick: 'pick', conf: 'conf', pick_usr: 'pickUsr' };
    for (const [columna, valor] of Object.entries(fila)) {
        const [casilla, campo] = columna.split('__');
        if (campo) casillas[casilla][nombres[campo]] = valor;
        else documento[columna] = valor;
    }
    return { ...documento, casillas };
}

/** Documentos sin checking de un almacén ('01' Principal, '08' M&M), en orden de programación. Sin retirados. */
async function documentosDeAlmacen(almacen) {
    const filas = await consulta(`${seleccion()}
        where p.cheking = 0 and p.almacen = @almacen and ${noRetirado('p')}
        order by p.idprogramacion`, { almacen: [sql.VarChar(255), almacen] });
    return filas.map(agruparCasillas);
}

/** Un documento, bloqueado (UPDLOCK) hasta el fin de la transacción si se pasa tx. */
async function leerDocumento(documento, { tx } = {}) {
    const filas = await consulta(`${seleccion({ bloquear: Boolean(tx) })}
        where p.documento = @documento`, parametroDocumento(documento), { tx });
    return filas[0] ? agruparCasillas(filas[0]) : null;
}

/**
 * Artículos del documento con su zona según el mapa producto→zona ('' = desconocido) y su part number
 * (campo Usr_001 del maestro de productos del ERP, solo lectura): primero el de prd0101 (Principal), que es el
 * más completo, y si está vacío el de prd0108 (M&M). NOLOCK: el ERP actualiza esas tablas en cada venta (stock)
 * y la hoja se arma dentro de la cola de transacciones; un part number no necesita lectura bloqueante.
 */
async function articulosConZona(documento, { tx } = {}) {
    return consulta(`
        select d.item, d.codi, d.descr, d.cant, z.codf, isnull(rtrim(z.zona), '') as zona,
            coalesce(nullif(rtrim(p1.Usr_001), ''), nullif(rtrim(p8.Usr_001), ''), '') as partNumber
        from dtl01fac d
        left join tbl01_api_almacen_zonas z on z.codi = d.codi
        left join prd0101 p1 with (nolock) on p1.codi = d.codi
        left join prd0108 p8 with (nolock) on p8.codi = d.codi
        where d.ndocu = @documento and left(d.codi, 4) <> '0303'
        order by d.item`, parametroDocumento(documento), { tx });
}

function llamarSP(tx, nombre, { documento, zona, nivel, usuario = 'no necesario' }) {
    return ejecutarSP(nombre, {
        documento: [sql.VarChar(255), documento],
        zona: [sql.VarChar(255), zona],
        nivel: [sql.Int, nivel],
        user: [sql.VarChar(255), usuario],
    }, { tx });
}

/** zX_imp = 1, usuario que imprimió, estado "IMPRESO Zx" y hora de impresión. */
const marcarImpreso = (tx, documento, casilla, usuario) =>
    llamarSP(tx, 'jc_documentos_estado_impreso', { documento, zona: CASILLAS[casilla].sp, nivel: 1, usuario });

/** zX_imp = 2, zX_pick = 1, usuario que pickea, estado "PICKING INICIADO Zx" y hora de picking. */
const marcarPicking = (tx, documento, casilla, usuario) =>
    llamarSP(tx, 'jc_documentos_estado_pick', { documento, zona: CASILLAS[casilla].sp, nivel: 1, usuario });

/** zX_conf = 1, recalcula cantidad_conf y el estado ("ZONA Zx TERMINADA" o "PICKING TERMINADO"). */
const marcarConfirmado = (tx, documento, casilla) =>
    llamarSP(tx, 'jc_documentos_estado_confirmado', { documento, zona: CASILLAS[casilla].sp, nivel: 1 });

/** programar.piking = 1: el documento queda listo para checking en el maestro. */
const marcarPickingCompleto = (tx, documento) =>
    llamarSP(tx, 'jc_documentos_estado_confirmado', { documento, zona: 'no necesario', nivel: 3 });

module.exports = {
    seleccion, agruparCasillas, // también las usa el maestro (avance por zona)
    documentosDeAlmacen, leerDocumento, articulosConZona,
    marcarImpreso, marcarPicking, marcarConfirmado, marcarPickingCompleto,
};
