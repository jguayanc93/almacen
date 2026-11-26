// SQL de "Buscar documento" (seguimiento): búsqueda y pasos de un documento. Solo lectura.
const { sql, consulta } = require('../db/ejecutar');
const { columnaRetirado } = require('./retiro.repo');

/** "26/11/2026 10:32" (formateado en SQL: la BD guarda hora local). */
const fechaHora = (columna) =>
    `case when ${columna} is null then null else convert(varchar(10), ${columna}, 103) + ' ' + convert(varchar(5), ${columna}, 108) end`;

/** Escapa los comodines de LIKE para buscar el texto tal cual. */
const textoLike = (texto) => `%${texto.replace(/[[\]%_]/g, (c) => `[${c}]`)}%`;

/** Documentos de la app (programados, de cualquier fecha y estado) por número o cliente; los más recientes primero. */
async function buscarDocumentos(texto, limite) {
    return consulta(`
        select top (@limite) p.documento, p.cliente, p.despacho, p.almacen,
               convert(varchar(10), p.fecha, 103) as fecha, concat(p.hora, ':', p.minutos) as hora,
               s.estado, ${columnaRetirado('p')} as retirado
        from tbl01_api_programar p
        left join tbl01_api_documento_estado s on s.documento = p.documento
        where p.documento like @patron or p.cliente like @patron
        order by p.idprogramacion desc`,
    { patron: [sql.VarChar(100), textoLike(texto)], limite: [sql.Int, limite] });
}

/**
 * Quién y cuándo hizo cada paso posterior a las zonas: checking, check de despacho y embalado,
 * con las horas de tbl01_api_documento_tiempos (la versión actual puede dejar varias filas por documento).
 */
async function pasosDocumento(documento) {
    const filas = await consulta(`
        select top 1 ch.usr as checking_usr, dc.checkeado, dc.usr as despacho_usr, em.embalado, em.em_usr,
               ${fechaHora('t.hora_imp')} as hora_imp, ${fechaHora('t.hora_pick')} as hora_pick,
               ${fechaHora('t.hora_check')} as hora_check, ${fechaHora('t.hora_despachocheck')} as hora_despachocheck,
               ${fechaHora('t.hora_embalado')} as hora_embalado
        from tbl01_api_programar p
        left join tbl01_api_almacen_documento_checking ch on ch.documento = p.documento
        left join tbl01_api_despacho_checking dc on dc.documento = p.documento
        left join tbl01_api_despacho_embalados em on em.documento = p.documento
        outer apply (
            select min(hora_imp) as hora_imp, max(hora_pick) as hora_pick, max(hora_check) as hora_check,
                   max(hora_despachocheck) as hora_despachocheck, max(hora_embalado) as hora_embalado
            from tbl01_api_documento_tiempos where documento = p.documento
        ) t
        where p.documento = @documento`, { documento: [sql.VarChar(255), documento] });
    return filas[0] ?? null;
}

/** Guía de remisión que el ERP emitió para la factura (solo lectura; no se toca nada del ERP). */
async function guiaDeDocumento(documento) {
    const filas = await consulta(`
        select top 1 ndocu as guia, convert(varchar(10), fecha, 103) as fecha, nomcho as chofer, plaveh as placa
        from mst01gui
        where cdocu = '51' and nrefe = @documento and flag <> '*'
        order by fecha desc`, { documento: [sql.VarChar(12), documento] });
    return filas[0] ?? null;
}

module.exports = { buscarDocumentos, pasosDocumento, guiaDeDocumento, textoLike };
