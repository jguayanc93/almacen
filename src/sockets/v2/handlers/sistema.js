const { comprobarBD } = require('../../../repositorios/sistema.repo');
const { db } = require('../../../config/env');
const { entrarAVista } = require('../rooms');
const { cerrarAccesoAdmin } = require('../middlewares/auth');

function registrar(definirEvento) {
    // Estado general: lo usa el indicador de conexión del frontend
    definirEvento('sistema:estado', async () => {
        const base = await comprobarBD();
        return {
            baseDatos: base,
            esProduccion: db.esProduccion,
            horaServidor: new Date().toISOString(),
        };
    });

    // El cliente avisa qué vista tiene abierta para recibir solo sus actualizaciones.
    // Cambiar de pantalla cierra el acceso de administrador (hay que volver a ingresar la clave).
    definirEvento('vista:entrar', async ({ socket, payload }) => {
        cerrarAccesoAdmin(socket);
        const room = await entrarAVista(socket, payload.vista ?? null);
        return { room };
    });
}

module.exports = { registrar };
