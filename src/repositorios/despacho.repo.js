// SQL de las pantallas de Despacho (Principal / M&M × Local / Provincia).
// Las listas se leen con un SELECT propio (incluye los documentos que aún están en el almacén);
// las acciones usan los mismos SP que la versión actual, solo su nivel 1.
const { sql, ejecutarSP, consulta } = require('../db/ejecutar');
const { noRetirado, columnaRetirado } = require('./retiro.repo');

const filtroPantalla = (almacen, despacho) => ({
    almacen: [sql.VarChar(255), almacen],
    despacho: [sql.Int, despacho],
});

/**
 * Documentos de una salida que aún no se embalan: los que siguen en el almacén (cheking = 0)
 * y los que ya pasaron el checking y esperan el check de despacho o el embalado.
 */
async function documentosDespacho(almacen, despacho) {
    return consulta(`
        select p.idprogramacion, p.documento, p.cliente, p.destino, p.nomtra, p.nomdep, p.nompro,
               p.tip_zona, p.cheking, convert(varchar, p.fecha, 103) as fecha, concat(p.hora, ':', p.minutos) as hora,
               c.checkeado, c.usr as check_usr, e.embalado, s.estado
        from tbl01_api_programar p
        left join tbl01_api_despacho_checking c on c.documento = p.documento
        left join tbl01_api_despacho_embalados e on e.documento = p.documento
        left join tbl01_api_documento_estado s on s.documento = p.documento
        where p.almacen = @almacen and p.despacho = @despacho
          and isnull(e.embalado, 0) = 0 and isnull(c.checkeado, 0) in (0, 1)
          and ${noRetirado('p')}
        order by p.idprogramacion`, filtroPantalla(almacen, despacho));
}

/** Direcciones registradas (rutas) de los clientes de esos documentos. */
async function rutasDespacho(almacen, despacho) {
    return consulta(`
        select p.documento, p.destino, r.dirent, r.zona, r.referencia
        from tbl01_api_programar p
        inner join tbl01_api_almacen_rutas r on r.codcli = p.cod_cli
        left join tbl01_api_despacho_embalados e on e.documento = p.documento
        where p.almacen = @almacen and p.despacho = @despacho and isnull(e.embalado, 0) = 0`,
    filtroPantalla(almacen, despacho));
}

/** Un documento bloqueado (UPDLOCK) hasta el fin de la transacción. */
async function leerParaDespacho(tx, documento) {
    const filas = await consulta(`
        select p.documento, p.almacen, p.despacho, p.cheking,
               c.checkeado, c.usr as check_usr, e.embalado, e.em_usr, ${columnaRetirado('p')} as retirado
        from tbl01_api_programar p with (updlock, rowlock)
        left join tbl01_api_despacho_checking c with (updlock, rowlock) on c.documento = p.documento
        left join tbl01_api_despacho_embalados e with (updlock, rowlock) on e.documento = p.documento
        where p.documento = @documento`, { documento: [sql.VarChar(255), documento] }, { tx });
    return filas[0] ?? null;
}

function llamarSP(tx, nombre, { documento, alm, salida, usuario }) {
    return ejecutarSP(nombre, {
        documento: [sql.VarChar(255), documento],
        user: [sql.VarChar(255), usuario],
        alm: [sql.Int, alm],
        nivel: [sql.Int, 1],
        salida: [sql.Char(1), salida],
    }, { tx });
}

/** despacho_checking.checkeado = 1 con el usuario, estado "CHECK DESPACHO". */
const marcarCheckDespacho = (tx, datos) => llamarSP(tx, 'jc_documentos_estado_check_despacho', datos);

/** checkeado = 2, embalados.embalado = 1 con el usuario, estado "EMBALADO": sale de Despacho. */
const marcarEmbalado = (tx, datos) => llamarSP(tx, 'jc_documentos_estado_embalado_despacho', datos);

module.exports = { documentosDespacho, rutasDespacho, leerParaDespacho, marcarCheckDespacho, marcarEmbalado };
