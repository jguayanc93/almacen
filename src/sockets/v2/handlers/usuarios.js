// Eventos de "Usuarios de almacén". Ver: todos; registrar, modificar y eliminar: solo administradores.
// La clave del administrador viaja en payload.clave (la quita requiereClave); la del usuario que se
// registra o modifica viaja en payload.claveNueva.
const servicio = require('../../../servicios/usuarios.service');
const { requiereClave, requiereAdmin } = require('../middlewares/auth');
const { avisarCambioOpciones } = require('../avisos');

const SOLO_ADMIN = { middlewares: [requiereClave, requiereAdmin] };

function registrar(definirEvento, servicios) {
    // -> { usuarios: [{ nombre, usuario, esAdmin }], generado }
    definirEvento('usuarios:listar', async () => servicio.listar());

    // { nombre, usuario, claveNueva, clave } -> { usuario, nombre }
    definirEvento('usuarios:crear', async ({ payload, usuario }) => {
        const r = await servicio.crear({ nombre: payload.nombre, usuario: payload.usuario, claveNueva: payload.claveNueva, admin: usuario });
        avisarCambioOpciones(servicios, `usuario ${r.usuario} registrado por ${usuario}`);
        return r;
    }, SOLO_ADMIN);

    // { usuario, nombre, claveNueva?, clave } -> { usuario, nombre, cambioNombre, cambioClave }
    definirEvento('usuarios:modificar', async ({ payload, usuario }) => {
        const r = await servicio.modificar({ usuario: payload.usuario, nombre: payload.nombre, claveNueva: payload.claveNueva, admin: usuario });
        avisarCambioOpciones(servicios, `usuario ${r.usuario} modificado por ${usuario}${r.cambioClave ? ' (nueva clave)' : ''}`);
        return r;
    }, SOLO_ADMIN);

    // { usuario, clave } -> { usuario, nombre }
    definirEvento('usuarios:eliminar', async ({ payload, usuario }) => {
        const r = await servicio.eliminar({ usuario: payload.usuario, admin: usuario });
        avisarCambioOpciones(servicios, `usuario ${r.usuario} eliminado por ${usuario}`);
        return r;
    }, SOLO_ADMIN);
}

module.exports = { registrar };
