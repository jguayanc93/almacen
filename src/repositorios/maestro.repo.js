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
 * Huella de los documentos sin checking: cambia cuando se programa, imprime, pickea, confirma
 * o checkea un documento (desde cualquiera de las dos versiones). Una sola consulta liviana.
 */
async function huellaMaestros() {
    const [fila] = await consulta(`
        select count(*) as n,
               isnull(checksum_agg(binary_checksum(p.documento, p.piking, p.despacho, p.tip_zona, p.almacen, e.estado)), 0) as h
        from tbl01_api_programar p
        left join tbl01_api_documento_estado e on e.documento = p.documento
        where p.cheking = 0`);
    return `${fila.n}:${fila.h}`;
}

module.exports = { listasMaestro, rutasDeDocumentosSinChecking, huellaMaestros };
