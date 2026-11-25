// SQL de las pantallas maestro (Ventanilla, Almacén Principal, M&M). Solo lectura.
const { sql, ejecutarSP, consulta } = require('../db/ejecutar');

/**
 * Las 3 listas del maestro tal como las devuelve jc_documentos_maestro.
 * @param {0|1|8} despacho  0 = Ventanilla, 1 = Almacén Principal, 8 = M&M
 * @param {'G'|'L'|'P'} salida General / Local / Provincia (Ventanilla la ignora)
 */
async function listasMaestro(despacho, salida) {
    const llamar = (mostrar) => ejecutarSP('jc_documentos_maestro', {
        despacho: [sql.Int, despacho],
        mostrar: [sql.VarChar(50), mostrar],
        salida: [sql.Char(1), salida],
    });
    const [nuevos, estados, terminados] = await Promise.all([
        llamar('nuevos'), llamar('estados'), llamar('terminados'),
    ]);
    return { nuevos, estados, terminados };
}

/**
 * Direcciones registradas en tbl01_api_almacen_rutas de los clientes que tienen documentos
 * sin checking en un almacén ('01' Principal, '08' M&M). Una fila por documento y dirección.
 */
async function rutasDeDocumentosSinChecking(almacen) {
    return consulta(`
        select p.documento, p.destino, r.dirent, r.zona, r.referencia
        from tbl01_api_programar p
        inner join tbl01_api_almacen_rutas r on r.codcli = p.cod_cli
        where p.cheking = 0 and p.despacho <> 1 and p.almacen = @almacen`,
    { almacen: [sql.VarChar(255), almacen] });
}

/**
 * Huella de todo lo que muestran las pantallas maestro. Cambia cuando se programa, reprograma,
 * imprime, pickea, confirma o checkea un documento, y cuando se asigna o cambia la ruta de una
 * dirección de esos clientes (desde cualquiera de las dos versiones). Una sola consulta liviana.
 * { tx } solo se usa en pruebas.
 */
async function huellaMaestros({ tx } = {}) {
    const [fila] = await consulta(`
        select
          (select count(*) from tbl01_api_programar where cheking = 0) as n,
          (select isnull(checksum_agg(binary_checksum(
                      p.documento, p.fecha, p.hora, p.minutos, p.cliente, p.cod_cli, p.destino,
                      p.piking, p.despacho, p.tip_zona, p.almacen, e.estado)), 0)
             from tbl01_api_programar p
             left join tbl01_api_documento_estado e on e.documento = p.documento
             where p.cheking = 0) as documentos,
          (select isnull(checksum_agg(binary_checksum(r.codcli, r.dirid, r.dirent, r.zona, r.referencia)), 0)
             from tbl01_api_almacen_rutas r
             where r.codcli in (select p.cod_cli from tbl01_api_programar p where p.cheking = 0)) as rutas`,
    {}, { tx });
    return `${fila.n}:${fila.documentos}:${fila.rutas}`;
}

module.exports = { listasMaestro, rutasDeDocumentosSinChecking, huellaMaestros };
