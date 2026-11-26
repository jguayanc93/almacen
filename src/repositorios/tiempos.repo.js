// Tabla de tiempos por documento (tbl01_api_documento_tiempos).
//
// Los SP la llenan a medias y nadie la usa todavía; el usuario autorizó ordenarla desde Node
// (siempre dentro de la misma transacción que la acción):
//  - el SP de impresión inserta una fila por cada impresión de zona → se deja una sola por documento
//    (la de la primera impresión);
//  - el SP del check de despacho escribe su hora en la columna del checking de ALMACÉN → se devuelve
//    ese valor y la hora va a despachocheck / hora_despachocheck;
//  - nadie registraba el embalado → embalado / hora_embalado.
const { sql, consulta } = require('../db/ejecutar');

const parametro = (documento) => ({ documento: [sql.VarChar(12), documento] });

/** Deja una sola fila por documento: la de la primera impresión. */
async function dejarUnaFila(tx, documento) {
    await consulta(`
        with filas as (
            select row_number() over (order by hora_imp) as n
            from tbl01_api_documento_tiempos where documento = @documento
        )
        delete from filas where n > 1`, parametro(documento), { tx });
}

/** Valor del checking de almacén antes de que el SP del check de despacho lo sobrescriba. */
async function checkingDeAlmacen(tx, documento) {
    const filas = await consulta(`
        select top 1 checking, hora_check from tbl01_api_documento_tiempos
        where documento = @documento order by hora_imp`, parametro(documento), { tx });
    return filas[0] ?? null;
}

/** Devuelve el checking de almacén a su valor y registra el check de despacho en sus columnas. */
async function registrarCheckDespacho(tx, documento, checkingPrevio) {
    await consulta(`
        update tbl01_api_documento_tiempos
        set checking = @checking, hora_check = @hora_check,
            despachocheck = 1, hora_despachocheck = getdate()
        where documento = @documento`, {
        ...parametro(documento),
        checking: [sql.Int, checkingPrevio?.checking ?? null],
        hora_check: [sql.DateTime, checkingPrevio?.hora_check ?? null],
    }, { tx });
}

async function registrarEmbalado(tx, documento) {
    await consulta(`
        update tbl01_api_documento_tiempos
        set embalado = 1, hora_embalado = getdate()
        where documento = @documento`, parametro(documento), { tx });
}

module.exports = { dejarUnaFila, checkingDeAlmacen, registrarCheckDespacho, registrarEmbalado };
