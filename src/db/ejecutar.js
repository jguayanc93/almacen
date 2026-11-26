// Helpers para ejecutar stored procedures y consultas parametrizadas.
// Devuelven filas como objetos {columna: valor} con los textos sin espacios sobrantes.
// Todas aceptan { tx } para ejecutarse dentro de una transacción (ver enTransaccion).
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

/** Request sobre la transacción indicada o sobre el pool. */
async function nuevoRequest(tx) {
    return tx ? tx.request() : (await obtenerPool()).request();
}

/** Ejecuta un SP y devuelve las filas del primer resultado. */
async function ejecutarSP(nombre, parametros, { tx } = {}) {
    const resultado = await agregarParametros(await nuevoRequest(tx), parametros).execute(nombre);
    return (resultado.recordset || []).map(limpiarFila);
}

/** Ejecuta un SP y devuelve todos sus resultados (para SPs con varios SELECT). */
async function ejecutarSPMultiple(nombre, parametros, { tx } = {}) {
    const resultado = await agregarParametros(await nuevoRequest(tx), parametros).execute(nombre);
    return (resultado.recordsets || []).map((filas) => filas.map(limpiarFila));
}

/** Consulta SQL parametrizada (nunca concatenar valores en el texto). */
async function consulta(texto, parametros, { tx } = {}) {
    const resultado = await agregarParametros(await nuevoRequest(tx), parametros).query(texto);
    return (resultado.recordset || []).map(limpiarFila);
}

// ---------- Transacciones ----------
//
// Las tablas de la app no tienen índices: cada UPDATE recorre la tabla entera y bloquea a su paso.
// Con varias acciones a la vez (p.ej. 3 operarios imprimiendo en la misma zona) SQL Server detecta
// bloqueos mutuos (deadlock, error 1205) y aborta una de ellas. Por eso:
//  1. las acciones de la v2 se ejecutan de a una, en orden de llegada (cada una dura décimas de segundo);
//  2. si aun así SQL Server elige la transacción como víctima (choque con la versión actual o con el
//     sistema que programa documentos), se reintenta: SQL Server ya la deshizo completa.
const ERROR_DEADLOCK = 1205;
const MAX_INTENTOS = 3;
const esDeadlock = (err) => err?.number === ERROR_DEADLOCK || err?.originalError?.info?.number === ERROR_DEADLOCK;
const pausa = (ms) => new Promise((resolver) => setTimeout(resolver, ms));

let cola = Promise.resolve();

/** Una transacción: confirma si fn termina bien y deshace todo si lanza un error. */
async function transaccion(fn) {
    const tx = new sql.Transaction(await obtenerPool());
    await tx.begin();
    try {
        const resultado = await fn(tx);
        await tx.commit();
        return resultado;
    } catch (err) {
        try {
            await tx.rollback();
        } catch {
            // SQL Server pudo haberla abortado ya; el error original es el que importa
        }
        throw err;
    }
}

async function conReintentos(fn) {
    for (let intento = 1; ; intento++) {
        try {
            return await transaccion(fn);
        } catch (err) {
            if (!esDeadlock(err) || intento >= MAX_INTENTOS) throw err;
            console.warn(`[db] deadlock (intento ${intento} de ${MAX_INTENTOS}), se reintenta la transacción`);
            await pausa(50 + Math.random() * 150 * intento);
        }
    }
}

/**
 * Ejecuta fn(tx) dentro de una transacción (todo o nada), en la cola de acciones.
 * Los SP llamados con { tx } quedan dentro de la misma transacción.
 * fn puede ejecutarse más de una vez (reintento por deadlock): solo debe leer y escribir en la BD.
 * No llamar a enTransaccion dentro de otra (esperaría su propio turno).
 */
function enTransaccion(fn) {
    const turno = cola.then(() => conReintentos(fn));
    cola = turno.catch(() => {});
    return turno;
}

module.exports = { sql, ejecutarSP, ejecutarSPMultiple, consulta, enTransaccion };
