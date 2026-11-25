// Arranque para pruebas locales: npm run demo
//
// - Se niega a arrancar contra la base de producción (la demo es para bdnava08).
// - Si el módulo nativo "canvas" no carga (p. ej. Node 24 en la PC de desarrollo con canvas
//   compilado para Node 20, que es la versión del servidor), lo reemplaza por uno vacío para que
//   la app arranque igual. En ese caso TODO funciona menos la impresión del PDF (código de barras).
const Module = require('node:module');
const { puerto, db } = require('../src/config/env');

if (db.esProduccion) {
    console.error(`[demo] .env apunta a producción (${db.database}). La demo solo corre contra la base de pruebas.`);
    console.error('[demo] Cambie DB_NAME en .env (ej. bdnava08) o use "npm start" en el servidor.');
    process.exit(1);
}

try {
    require('canvas');
} catch {
    console.warn(`[demo] "canvas" no carga con Node ${process.version} (el servidor usa Node 20).`);
    console.warn('[demo] La app arranca igual, pero IMPRIMIR NO FUNCIONA: el documento quedaría marcado');
    console.warn('[demo] como impreso sin generar el PDF. No use "Imprimir" en esta demo.');
    const cargarOriginal = Module._load;
    Module._load = function (pedido, ...resto) {
        if (pedido === 'canvas') return { createCanvas: () => ({}) };
        return cargarOriginal.call(this, pedido, ...resto);
    };
}

console.log(`[demo] Base de datos: ${db.database} (pruebas)`);
console.log(`[demo] Versión actual: http://localhost:${puerto}/   ·   Versión nueva: http://localhost:${puerto}/v2/`);
require('../index.js');
