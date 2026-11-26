// SQL del checking. Usa el mismo SP que la versión actual (jc_documentos_estado_check),
// pero siempre dentro de una transacción (ver checking.service.js).
const { sql, ejecutarSP, consulta } = require('../db/ejecutar');
const { columnaRetirado } = require('./retiro.repo');

/**
 * Lee el documento y lo bloquea (UPDLOCK) hasta el fin de la transacción: si otro checking del mismo
 * documento llega a la vez, espera a que este termine y luego ve el estado ya actualizado.
 */
async function leerParaChecking(tx, documento) {
    const filas = await consulta(`
        select p.documento, p.almacen, p.despacho, p.piking, p.cheking, p.tip_zona, ${columnaRetirado('p')} as retirado
        from tbl01_api_programar p with (updlock, rowlock)
        where p.documento = @documento`,
    { documento: [sql.VarChar(255), documento] }, { tx });
    return filas[0] ?? null;
}

/** Usuario que registró el checking (para avisar "ya fue hecho por ..."). */
async function usuarioDelChecking(tx, documento) {
    const filas = await consulta(
        'select usr from tbl01_api_almacen_documento_checking where documento = @documento',
        { documento: [sql.VarChar(255), documento] }, { tx });
    return filas[0]?.usr || null;
}

function nivelChecking(tx, { documento, zona = 'no necesario', nivel, usuario = 'no necesario' }) {
    return ejecutarSP('jc_documentos_estado_check', {
        documento: [sql.VarChar(255), documento],
        zona: [sql.VarChar(255), zona],
        nivel: [sql.Int, nivel],
        user: [sql.VarChar(255), usuario],
    }, { tx });
}

/**
 * Los pasos del checking, en el mismo orden que la versión actual:
 *  1. zX_pick = 2 en cada zona del documento (sale del picking de las zonas)
 *  2. registra el checking ('1' almacén 01 / '8' almacén 08) con el usuario y el estado CHECKING TERMINADO
 *  3. tiempos.checking = 1 y programar.cheking = 1 (sale del maestro)
 *  5. despacho_embalados.embalado = 0 (aparece en Despacho)
 * El nivel 4 del SP solo relee listas para refrescar pantallas: aquí se reemplaza por avisos.
 */
async function aplicarChecking(tx, { documento, zonas, identificador, usuario }) {
    for (const zona of zonas) {
        await nivelChecking(tx, { documento, zona, nivel: 1 });
    }
    await nivelChecking(tx, { documento, zona: identificador, nivel: 2, usuario });
    await nivelChecking(tx, { documento, nivel: 3 });
    await nivelChecking(tx, { documento, nivel: 5 });
}

module.exports = { leerParaChecking, usuarioDelChecking, aplicarChecking };
