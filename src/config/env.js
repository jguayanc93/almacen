// Configuración central leída desde .env (ver .env.example)
const path = require('node:path');
require('dotenv').config({ path: path.join(__dirname, '..', '..', '.env') });

const requeridas = ['DB_SERVER', 'DB_NAME', 'DB_USER', 'DB_PASSWORD'];
const faltantes = requeridas.filter((k) => !process.env[k]);
if (faltantes.length) {
    throw new Error(`Faltan variables en .env: ${faltantes.join(', ')} (ver .env.example)`);
}

const BD_PRODUCCION = 'bdnava01';

// Usuarios (campo `usuario` de tbl01_api_almacen_usuarios) que pueden usar las opciones administrativas:
// rutas, modificar despacho, retirar documentos y usuarios. Separados por coma, sin distinguir mayúsculas.
const administradores = String(process.env.ADMINISTRADORES ?? '')
    .split(',').map((u) => u.trim().toLowerCase()).filter(Boolean);

module.exports = {
    puerto: Number(process.env.PORT) || 3001,
    administradores,
    // Registro de acciones administrativas (quién retiró un documento, cambió una salida, etc.)
    archivoRegistroAdmin: process.env.REGISTRO_ADMINISTRACION
        || path.join(__dirname, '..', '..', 'registros', 'administracion.log'),
    db: {
        server: process.env.DB_SERVER,
        database: process.env.DB_NAME,
        user: process.env.DB_USER,
        password: process.env.DB_PASSWORD,
        esProduccion: process.env.DB_NAME === BD_PRODUCCION,
    },
};
