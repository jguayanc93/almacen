// Usuarios de almacén: ver, registrar, modificar y eliminar (los cambios son solo para administradores).
//
// Reglas:
//  - ni el usuario ni la clave se repiten (sin distinguir mayúsculas): la clave identifica al operario;
//  - el usuario no se cambia (es lo que queda en el historial de cada documento): se elimina y se crea otro;
//  - nadie puede eliminarse a sí mismo;
//  - las claves nuevas tienen de 4 a 50 caracteres, sin espacios. Las existentes siguen sirviendo.
// Las claves nunca se devuelven ni se registran.
const { enTransaccion } = require('../db/ejecutar');
const repo = require('../repositorios/usuarios.repo');
const { registrarAccion } = require('./registroAdmin');
const { esAdministrador } = require('../utils/permisos');
const { ErrorApp } = require('../utils/errores');

function nombreValido(valor) {
    const nombre = String(valor ?? '').replace(/\s+/g, ' ').trim().toUpperCase();
    if (nombre.length < 3) throw new ErrorApp('Escriba el nombre completo (al menos 3 caracteres).', 'NOMBRE_INVALIDO');
    if (nombre.length > 100) throw new ErrorApp('El nombre no puede pasar de 100 caracteres.', 'NOMBRE_INVALIDO');
    return nombre;
}

function usuarioValido(valor) {
    const usuario = String(valor ?? '').trim();
    if (!/^[A-Za-z0-9._-]{2,50}$/.test(usuario)) {
        throw new ErrorApp('El usuario debe tener de 2 a 50 caracteres: letras, números, punto o guiones, sin espacios.', 'USUARIO_INVALIDO');
    }
    return usuario;
}

function claveValida(valor) {
    const clave = String(valor ?? '');
    if (/\s/.test(clave)) throw new ErrorApp('La clave no puede tener espacios.', 'CLAVE_NUEVA_INVALIDA');
    if (clave.length < 4 || clave.length > 50) throw new ErrorApp('La clave debe tener de 4 a 50 caracteres.', 'CLAVE_NUEVA_INVALIDA');
    return clave;
}

const mismoUsuario = (a, b) => String(a ?? '').trim().toLowerCase() === String(b ?? '').trim().toLowerCase();

async function listar() {
    const filas = await repo.listarUsuarios();
    return {
        generado: new Date().toISOString(),
        usuarios: filas.map((f) => ({ nombre: f.nombre, usuario: f.usuario, esAdmin: esAdministrador(f.usuario) })),
    };
}

async function verificarClaveLibre(tx, clave, excepto) {
    if (await repo.usuarioConClave(tx, clave, excepto)) {
        throw new ErrorApp('Esa clave ya la usa otro trabajador. Elija otra.', 'CLAVE_DUPLICADA');
    }
}

async function crear({ nombre, usuario, claveNueva, admin }) {
    const datos = { nombre: nombreValido(nombre), usuario: usuarioValido(usuario), clave: claveValida(claveNueva) };
    await enTransaccion(async (tx) => {
        const existente = await repo.leerUsuario(tx, datos.usuario);
        if (existente) throw new ErrorApp(`El usuario ${existente.usuario} ya existe (${existente.nombre}).`, 'USUARIO_DUPLICADO');
        await verificarClaveLibre(tx, datos.clave, null);
        await repo.crearUsuario(tx, datos);
    });
    await registrarAccion({ accion: 'usuario-crear', usuario: admin, afectado: datos.usuario, nombre: datos.nombre });
    return { usuario: datos.usuario, nombre: datos.nombre };
}

/** Cambia el nombre y, si viene claveNueva, la clave. */
async function modificar({ usuario, nombre, claveNueva, admin }) {
    const objetivo = usuarioValido(usuario);
    const nuevoNombre = nombreValido(nombre);
    const clave = claveNueva ? claveValida(claveNueva) : null;
    const resultado = await enTransaccion(async (tx) => {
        const actual = await repo.leerUsuario(tx, objetivo);
        if (!actual) throw new ErrorApp(`El usuario ${objetivo} ya no existe.`, 'USUARIO_NO_ENCONTRADO');
        if (clave) await verificarClaveLibre(tx, clave, actual.usuario);
        if (actual.nombre === nuevoNombre && !clave) throw new ErrorApp('No hay cambios para guardar.', 'SIN_CAMBIOS');
        const filas = await repo.actualizarUsuario(tx, actual.usuario, { nombre: nuevoNombre, clave });
        if (filas !== 1) throw new ErrorApp('No se pudo guardar. Intente nuevamente.', 'NO_GUARDADO');
        return { usuario: actual.usuario, nombre: nuevoNombre, cambioNombre: actual.nombre !== nuevoNombre, cambioClave: Boolean(clave) };
    });
    await registrarAccion({
        accion: 'usuario-modificar', usuario: admin, afectado: resultado.usuario,
        nombre: resultado.nombre, cambioNombre: resultado.cambioNombre, cambioClave: resultado.cambioClave,
    });
    return resultado;
}

async function eliminar({ usuario, admin }) {
    const objetivo = usuarioValido(usuario);
    if (mismoUsuario(objetivo, admin)) throw new ErrorApp('No puede eliminar su propio usuario.', 'ELIMINAR_PROPIO');
    const eliminado = await enTransaccion(async (tx) => {
        const actual = await repo.leerUsuario(tx, objetivo);
        if (!actual) throw new ErrorApp(`El usuario ${objetivo} ya no existe.`, 'USUARIO_NO_ENCONTRADO');
        const filas = await repo.eliminarUsuario(tx, actual.usuario);
        if (filas !== 1) throw new ErrorApp('No se pudo eliminar. Intente nuevamente.', 'NO_GUARDADO');
        return actual;
    });
    await registrarAccion({ accion: 'usuario-eliminar', usuario: admin, afectado: eliminado.usuario, nombre: eliminado.nombre });
    return { usuario: eliminado.usuario, nombre: eliminado.nombre };
}

module.exports = { listar, crear, modificar, eliminar };
