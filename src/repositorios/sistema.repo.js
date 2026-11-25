const { consulta } = require('../db/ejecutar');

/** Verifica que la base de datos responde. */
async function comprobarBD() {
    const filas = await consulta('select DB_NAME() as base');
    return filas[0].base;
}

module.exports = { comprobarBD };
