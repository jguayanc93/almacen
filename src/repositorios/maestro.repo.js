// SQL de las pantallas maestro (Ventanilla, Almacén Principal, M&M). Solo lectura.
const { sql, consulta } = require('../db/ejecutar');
const { seleccion, agruparCasillas } = require('./zonas.repo');
const { noRetirado } = require('./retiro.repo');

// Qué documentos ve cada pantalla (mismo criterio que jc_documentos_maestro):
//  - Ventanilla: despacho 1 de cualquier almacén;
//  - Principal / M&M: su almacén, sin Ventanilla (General) o solo Local (3) / Provincia (4).
const FILTRO_SALIDA = { G: 'p.despacho <> 1', L: 'p.despacho = 3', P: 'p.despacho = 4' };

/**
 * Documentos sin checking de una pantalla maestro, en orden de llegada, con el avance de cada zona
 * (casillas). Sin retirados. Las condiciones salen de listas cerradas, nunca del navegador.
 * @param {{ codigoAlmacen: string|null }} conf  null = Ventanilla
 * @param {'G'|'L'|'P'} salida
 */
async function documentosMaestro(conf, salida) {
    const condicion = conf.codigoAlmacen ? `p.almacen = @almacen and ${FILTRO_SALIDA[salida]}` : 'p.despacho = 1';
    const filas = await consulta(`${seleccion()}
        where p.cheking = 0 and ${condicion} and ${noRetirado('p')}
        order by p.idprogramacion`,
    conf.codigoAlmacen ? { almacen: [sql.VarChar(255), conf.codigoAlmacen] } : {});
    return filas.map(agruparCasillas);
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
 * Huella de todo lo que muestran las pantallas maestro y de zona. Cambia cuando se programa,
 * reprograma, imprime, pickea, confirma o checkea un documento, y cuando se asigna o cambia la ruta
 * de una dirección de esos clientes (desde cualquiera de las dos versiones). Una sola consulta liviana.
 * { tx } solo se usa en pruebas.
 */
async function huellaDocumentos({ tx } = {}) {
    const [fila] = await consulta(`
        select
          (select count(*) from tbl01_api_programar where cheking = 0) as n,
          (select isnull(checksum_agg(binary_checksum(
                      p.documento, p.fecha, p.hora, p.minutos, p.cliente, p.cod_cli, p.destino,
                      p.piking, p.despacho, p.tip_zona, p.almacen, e.estado)), 0)
             from tbl01_api_programar p
             left join tbl01_api_documento_estado e on e.documento = p.documento
             where p.cheking = 0) as documentos,
          (select isnull(checksum_agg(binary_checksum(
                      i.documento, i.z1_imp, i.z2_imp, i.z3_imp, i.desconocido_imp,
                      i.z1_usr, i.z2_usr, i.z3_usr, i.desconocido_usr)), 0)
             from tbl01_api_almacen_documento_impreso i
             where i.documento in (select documento from tbl01_api_programar where cheking = 0)) as impresos,
          (select isnull(checksum_agg(binary_checksum(
                      k.documento, k.z1_pick, k.z2_pick, k.z3_pick, k.desconocido_pick,
                      k.z1_conf, k.z2_conf, k.z3_conf, k.desconocido_conf, k.cantidad_pick, k.cantidad_conf,
                      k.z1_usr, k.z2_usr, k.z3_usr, k.desconocido_usr)), 0)
             from tbl01_api_almacen_documento_piking k
             where k.documento in (select documento from tbl01_api_programar where cheking = 0)) as pickings,
          (select isnull(checksum_agg(binary_checksum(c.documento, c.checkeado, c.usr, e.embalado, e.em_usr, e.retirar)), 0)
             from tbl01_api_despacho_checking c
             inner join tbl01_api_despacho_embalados e on e.documento = c.documento
             where isnull(e.embalado, 0) = 0) as despacho,
          (select isnull(checksum_agg(binary_checksum(r.codcli, r.dirid, r.dirent, r.zona, r.referencia)), 0)
             from tbl01_api_almacen_rutas r
             where r.codcli in (select p.cod_cli from tbl01_api_programar p
                                left join tbl01_api_despacho_embalados e on e.documento = p.documento
                                where isnull(e.embalado, 0) = 0)) as rutas`,
    {}, { tx });
    return `${fila.n}:${fila.documentos}:${fila.impresos}:${fila.pickings}:${fila.despacho}:${fila.rutas}`;
}

module.exports = { documentosMaestro, rutasDeDocumentosSinChecking, huellaDocumentos };
