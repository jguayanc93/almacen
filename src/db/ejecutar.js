// Helpers para ejecutar stored procedures y consultas parametrizadas.
// Devuelven filas como objetos {columna: valor} con los textos sin espacios sobrantes.
const { sql, obtenerPool } = require('./pool');

function limpiarFila(fila) {
    const limpia = {};
    for (const [columna, valor] of Object.entries(fila)) {
        limpia[columna] = typeof valor === 'string' ? valor.trim() : valor;
    }
    return limpia;
}

/**
 * @param {Object<string, [import('mssql').ISqlType|Function, any]>} parametros
 *   ej: { documento: [sql.VarChar, 'F001-123'], nivel: [sql.Int, 1] }
 */
function agregarParametros(request, parametros = {}) {
    for (const [nombre, [tipo, valor]] of Object.entries(parametros)) {
        request.input(nombre, tipo, valor);
    }
    return request;
}

/** Ejecuta un SP y devuelve las filas del primer resultado. */
async function ejecutarSP(nombre, parametros) {
    const pool = await obtenerPool();
    const resultado = await agregarParametros(pool.request(), parametros).execute(nombre);
    return (resultado.recordset || []).map(limpiarFila);
}

/** Ejecuta un SP y devuelve todos sus resultados (para SPs con varios SELECT). */
async function ejecutarSPMultiple(nombre, parametros) {
    const pool = await obtenerPool();
    const resultado = await agregarParametros(pool.request(), parametros).execute(nombre);
    return (resultado.recordsets || []).map((filas) => filas.map(limpiarFila));
}

/** Consulta SQL parametrizada (nunca concatenar valores en el texto). */
async function consulta(texto, parametros) {
    const pool = await obtenerPool();
    const resultado = await agregarParametros(pool.request(), parametros).query(texto);
    return (resultado.recordset || []).map(limpiarFila);
}

module.exports = { sql, ejecutarSP, ejecutarSPMultiple, consulta };
