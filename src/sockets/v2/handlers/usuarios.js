// Eventos de "Usuarios de almacén": solo con la pantalla abierta por un administrador (ver requiereAccesoAdmin);
// las acciones quedan a nombre de quien entró. La clave del usuario que se registra o modifica viaja en
// payload.claveNueva.
const servicio = require('../../../servicios/usuarios.service');
const { requiereAccesoAdmin } = require('../middlewares/auth');
const { avisarCambioOpciones } = require('../avisos');

const ACCESO = { middlewares: [requiereAccesoAdmin('usuarios')] };

function registrar(definirEvento, servicios) {
    // -> { usuarios: [{ nombre, usuario, esAdmin }], generado }
    definirEvento('usuarios:listar', async () => servicio.listar(), ACCESO);

    // { nombre, usuario, claveNueva } -> { usuario, nombre }
    definirEvento('usuarios:crear', async ({ payload, usuario }) => {
        const r = await servicio.crear({ nombre: payload.nombre, usuario: payload.usuario, claveNueva: payload.claveNueva, admin: usuario });
        avisarCambioOpciones(servicios, `usuario ${r.usuario} registrado por ${usuario}`);
        return r;
    }, ACCESO);

    // { usuario, nombre, claveNueva? } -> { usuario, nombre, cambioNombre, cambioClave }
    definirEvento('usuarios:modificar', async ({ payload, usuario }) => {
        const r = await servicio.modificar({ usuario: payload.usuario, nombre: payload.nombre, claveNueva: payload.claveNueva, admin: usuario });
        avisarCambioOpciones(servicios, `usuario ${r.usuario} modificado por ${usuario}${r.cambioClave ? ' (nueva clave)' : ''}`);
        return r;
    }, ACCESO);

    // { usuario } -> { usuario, nombre }
    definirEvento('usuarios:eliminar', async ({ payload, usuario }) => {
        const r = await servicio.eliminar({ usuario: payload.usuario, admin: usuario });
        avisarCambioOpciones(servicios, `usuario ${r.usuario} eliminado por ${usuario}`);
        return r;
    }, ACCESO);
}

module.exports = { registrar };
