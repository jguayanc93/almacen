// SQL de los usuarios de almacén (tbl01_api_almacen_usuarios: nombre, usuario, clave).
// La clave es el número de trabajador con el que cada operario firma sus acciones.
// Las comparaciones de usuario y clave no distinguen mayúsculas (collation de la BD), igual que el ingreso.
const { sql, consulta } = require('../db/ejecutar');

const V = (valor, largo = 255) => [sql.VarChar(largo), valor];

/** Devuelve el nombre de usuario asociado a la clave (número de trabajador) o null. */
async function buscarUsuarioPorClave(clave) {
    const filas = await consulta(
        'select usuario from tbl01_api_almacen_usuarios where clave=@clave',
        { clave: [sql.VarChar, clave] }
    );
    return filas.length ? filas[0].usuario : null;
}

/** Lista para la pantalla de usuarios (sin claves). */
async function listarUsuarios() {
    return consulta('select nombre, usuario from tbl01_api_almacen_usuarios order by nombre, usuario');
}

// En las transacciones se bloquea la tabla (HOLDLOCK) para que dos altas a la vez no repitan usuario o clave.

async function leerUsuario(tx, usuario) {
    const filas = await consulta(
        'select nombre, usuario from tbl01_api_almacen_usuarios with (updlock, holdlock) where usuario = @usuario',
        { usuario: V(usuario, 50) }, { tx });
    return filas[0] ?? null;
}

/** Usuario que ya usa esa clave (sin contar a `excepto`), o null. */
async function usuarioConClave(tx, clave, excepto = null) {
    const filas = await consulta(`
        select top 1 usuario from tbl01_api_almacen_usuarios with (updlock, holdlock)
        where clave = @clave and (@excepto is null or usuario <> @excepto)`,
    { clave: V(clave, 50), excepto: V(excepto, 50) }, { tx });
    return filas[0]?.usuario ?? null;
}

async function crearUsuario(tx, { nombre, usuario, clave }) {
    await consulta(
        'insert into tbl01_api_almacen_usuarios (nombre, usuario, clave) values (@nombre, @usuario, @clave)',
        { nombre: V(nombre), usuario: V(usuario, 50), clave: V(clave, 50) }, { tx });
}

/** Cambia el nombre y, si se indica, la clave. Devuelve las filas cambiadas. */
async function actualizarUsuario(tx, usuario, { nombre, clave = null }) {
    const [fila] = await consulta(`
        update tbl01_api_almacen_usuarios set nombre = @nombre, clave = coalesce(@clave, clave)
        where usuario = @usuario;
        select @@rowcount as filas;`,
    { usuario: V(usuario, 50), nombre: V(nombre), clave: V(clave, 50) }, { tx });
    return fila.filas;
}

async function eliminarUsuario(tx, usuario) {
    const [fila] = await consulta(`
        delete from tbl01_api_almacen_usuarios where usuario = @usuario;
        select @@rowcount as filas;`, { usuario: V(usuario, 50) }, { tx });
    return fila.filas;
}

module.exports = {
    buscarUsuarioPorClave, listarUsuarios, leerUsuario, usuarioConClave, crearUsuario, actualizarUsuario, eliminarUsuario,
};
