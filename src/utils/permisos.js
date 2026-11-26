// Administradores: usuarios de la lista ADMINISTRADORES del .env (sin distinguir mayúsculas).
const { administradores } = require('../config/env');

const hayAdministradores = () => administradores.length > 0;

function esAdministrador(usuario) {
    return administradores.includes(String(usuario ?? '').trim().toLowerCase());
}

module.exports = { esAdministrador, hayAdministradores };
