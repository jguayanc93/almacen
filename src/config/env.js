// Configuración central leída desde .env (ver .env.example)
const path = require('node:path');
require('dotenv').config({ path: path.join(__dirname, '..', '..', '.env') });

const requeridas = ['DB_SERVER', 'DB_NAME', 'DB_USER', 'DB_PASSWORD'];
const faltantes = requeridas.filter((k) => !process.env[k]);
if (faltantes.length) {
    throw new Error(`Faltan variables en .env: ${faltantes.join(', ')} (ver .env.example)`);
}

const BD_PRODUCCION = 'bdnava01';

module.exports = {
    puerto: Number(process.env.PORT) || 3001,
    db: {
        server: process.env.DB_SERVER,
        database: process.env.DB_NAME,
        user: process.env.DB_USER,
        password: process.env.DB_PASSWORD,
        esProduccion: process.env.DB_NAME === BD_PRODUCCION,
    },
};
