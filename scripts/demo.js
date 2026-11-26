// Arranque para pruebas locales: npm run demo
// Se niega a arrancar contra la base de producción (la demo es para la base de pruebas, p.ej. bdnava08).
const { puerto, db } = require('../src/config/env');

if (db.esProduccion) {
    console.error(`[demo] .env apunta a producción (${db.database}). La demo solo corre contra la base de pruebas.`);
    console.error('[demo] Cambie DB_NAME en .env (ej. bdnava08) o use "npm start" en el servidor.');
    process.exit(1);
}

console.log(`[demo] Base de datos: ${db.database} (pruebas) · http://localhost:${puerto}/`);
require('../index.js');
