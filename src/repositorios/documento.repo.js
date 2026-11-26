// SQL del detalle de un documento (panel que se abre al hacer clic en un documento). Solo lectura.
const { sql, consulta } = require('../db/ejecutar');
const { columnaRetirado } = require('./retiro.repo');

const parametro = (documento) => ({ documento: [sql.VarChar(255), documento] });

/** Cabecera: datos de programación, destino, observación de la factura y estado actual. */
async function cabeceraDocumento(documento, { tx } = {}) {
    const filas = await consulta(`
        select top 1 a.documento, a.cliente, a.despacho, a.almacen, a.tip_zona, a.piking, a.cheking,
               convert(varchar, a.fecha, 103) as fecha, concat(a.hora, ':', a.minutos) as hora,
               a.destino, a.nomdep, a.nompro, a.nomtra, a.nom_ejecutivo, a.cod_cli, b.observ, e.estado,
               ${columnaRetirado('a')} as retirado
        from tbl01_api_programar a
        left join mst01fac b on b.ndocu = a.documento
        left join tbl01_api_documento_estado e on e.documento = a.documento
        where a.documento = @documento`, parametro(documento), { tx });
    return filas[0] ?? null;
}

/** Artículos de la factura (misma consulta que la versión actual: excluye códigos 0303). */
async function itemsDocumento(documento) {
    return consulta(`
        select descr as descripcion, cant as cantidad
        from dtl01fac
        where ndocu = @documento and left(codi, 4) <> '0303'
        order by item`, parametro(documento));
}

/** Direcciones registradas del cliente del documento, con la dirección de la factura. */
async function rutasDeDocumento(documento) {
    return consulta(`
        select p.documento, p.destino, r.dirid, r.dirent, r.zona, r.referencia
        from tbl01_api_programar p
        inner join tbl01_api_almacen_rutas r on r.codcli = p.cod_cli
        where p.documento = @documento`, parametro(documento));
}

module.exports = { cabeceraDocumento, itemsDocumento, rutasDeDocumento };
