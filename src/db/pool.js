// Pool único de conexiones a SQL Server para la v2.
// Reemplaza el patrón "abrir una conexión nueva por consulta" de la versión actual.
const sql = require('mssql');
const { db } = require('../config/env');

const configuracion = {
    server: db.server,
    database: db.database,
    user: db.user,
    password: db.password,
    options: {
        encrypt: false,
        trustServerCertificate: true,
    },
    pool: {
        max: 10,
        min: 0,
        idleTimeoutMillis: 30000,
    },
};

let promesaPool = null;

function obtenerPool() {
    if (!promesaPool) {
        const pool = new sql.ConnectionPool(configuracion);
        // Sin este listener un error de red tumbaría el proceso
        pool.on('error', (err) => console.error('[db] error en el pool:', err.message));
        promesaPool = pool.connect().catch((err) => {
            promesaPool = null; // permite reintentar en la siguiente consulta
            throw err;
        });
    }
    return promesaPool;
}

async function cerrarPool() {
    if (promesaPool) {
        const pool = await promesaPool.catch(() => null);
        promesaPool = null;
        if (pool) await pool.close();
    }
}

module.exports = { sql, obtenerPool, cerrarPool };
