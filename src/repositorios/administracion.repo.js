// SQL de las acciones administrativas sobre un documento (modificar despacho, retirar).
// Solo tablas de esta app (tbl01_api_*); nada del ERP.
const { sql, consulta } = require('../db/ejecutar');
const { columnaRetirado } = require('./retiro.repo');

const parametro = (documento) => ({ documento: [sql.VarChar(255), documento] });

/** El documento bloqueado (UPDLOCK) hasta el fin de la transacción. */
async function leerParaAdministrar(tx, documento) {
    const filas = await consulta(`
        select top 1 p.documento, p.despacho, p.almacen, p.cheking, s.estado,
               isnull(em.embalado, 0) as embalado, em.em_usr, ${columnaRetirado('p')} as retirado
        from tbl01_api_programar p with (updlock, rowlock)
        left join tbl01_api_documento_estado s with (updlock, rowlock) on s.documento = p.documento
        left join tbl01_api_despacho_embalados em with (updlock, rowlock) on em.documento = p.documento
        where p.documento = @documento`, parametro(documento), { tx });
    return filas[0] ?? null;
}

/** Cambia el tipo de salida (1 Ventanilla, 3 Local, 4 Provincia). Devuelve las filas cambiadas. */
async function cambiarDespacho(tx, documento, despacho) {
    const [fila] = await consulta(`
        update tbl01_api_programar set despacho = @despacho where documento = @documento;
        select @@rowcount as filas;`,
    { ...parametro(documento), despacho: [sql.Int, despacho] }, { tx });
    return fila.filas;
}

module.exports = { leerParaAdministrar, cambiarDespacho };
