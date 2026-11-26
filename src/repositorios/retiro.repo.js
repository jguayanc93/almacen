// Documentos retirados: facturas anuladas (por el cliente o el vendedor) después de programadas.
//
// No se borran: quedan con estado 'RETIRADO' y con tbl01_api_despacho_embalados.retirar = 1, una columna
// que ya existía sin uso y que ningún SP modifica (así la marca no se pierde aunque alguien siga moviendo
// el documento desde la versión actual). La marca va por número de documento: si el sistema externo lo
// volviera a programar, seguiría oculto en la app.
const { sql, consulta } = require('../db/ejecutar');

const existeRetiro = (alias) =>
    `exists (select 1 from tbl01_api_despacho_embalados rx where rx.documento = ${alias}.documento and rx.retirar = 1)`;

/** Condición SQL: el documento de la tabla con ese alias NO está retirado. */
const noRetirado = (alias) => `not ${existeRetiro(alias)}`;

/** Columna SQL: 1 si el documento de la tabla con ese alias está retirado, 0 si no. */
const columnaRetirado = (alias) => `case when ${existeRetiro(alias)} then 1 else 0 end`;

/** Documentos retirados (para filtrar listas que vienen de los SP de la versión actual). */
async function documentosRetirados() {
    const filas = await consulta('select distinct documento from tbl01_api_despacho_embalados where retirar = 1');
    return new Set(filas.map((f) => f.documento));
}

/**
 * Marca el documento como retirado (dentro de la transacción de la acción).
 * Si por algún motivo faltara su fila en embalados o estado, se crea (como lo hace el SP de programación).
 */
async function marcarRetirado(tx, documento) {
    const parametros = { documento: [sql.VarChar(255), documento] };
    await consulta(`
        update tbl01_api_despacho_embalados set retirar = 1 where documento = @documento;
        if @@rowcount = 0 insert into tbl01_api_despacho_embalados values (@documento, 0, '', 1, 0, '');
        update tbl01_api_documento_estado set estado = 'RETIRADO' where documento = @documento;
        if @@rowcount = 0 insert into tbl01_api_documento_estado values (@documento, 'RETIRADO');`,
    parametros, { tx });
}

module.exports = { noRetirado, columnaRetirado, documentosRetirados, marcarRetirado };
