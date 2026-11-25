const { sql, consulta } = require('../db/ejecutar');

/** Devuelve el nombre de usuario asociado a la clave (número de trabajador) o null. */
async function buscarUsuarioPorClave(clave) {
    const filas = await consulta(
        'select usuario from tbl01_api_almacen_usuarios where clave=@clave',
        { clave: [sql.VarChar, clave] }
    );
    return filas.length ? filas[0].usuario : null;
}

module.exports = { buscarUsuarioPorClave };
