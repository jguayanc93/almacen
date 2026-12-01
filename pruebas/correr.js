// Corre las pruebas automáticas, una tras otra (cada una en su propio proceso).
//   npm test                    -> todas (servidor + navegador), ≈5 min
//   npm run prueba:servidor     -> solo las de servidor
//   npm run prueba:navegador    -> solo las de navegador (Chrome sin ventana)
//   npm run prueba:carga        -> la de carga (aparte, ver carga.js)
//   npm run prueba:sincronizacion -> 50 PCs y 15 ventanas deben ver lo mismo (aparte, ver sincronizacion.js)
//
// Requisitos: .env apuntando a la base de PRUEBAS (se niegan a correr contra producción) y
// "npm install" con las dependencias de desarrollo (puppeteer, socket.io-client).
// Crean datos temporales (facturas, un usuario, una ruta) y los quitan al terminar.
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const GRUPOS = {
    servidor: ['unidad', 'cola', 'zonas', 'despacho', 'eventos', 'opciones'],
    navegador: ['maestro', 'zonas', 'despacho', 'opciones', 'pantalla'],
};

const pedido = process.argv[2];
if (pedido && !GRUPOS[pedido]) {
    console.error(`Grupo desconocido: ${pedido}. Use: ${Object.keys(GRUPOS).join(' | ')}`);
    process.exit(1);
}
const archivos = Object.entries(GRUPOS)
    .filter(([grupo]) => !pedido || grupo === pedido)
    .flatMap(([grupo, nombres]) => nombres.map((n) => `${grupo}/${n}.js`));

const resultados = [];
for (const archivo of archivos) {
    console.log(`\n━━━━━━━━ ${archivo} ━━━━━━━━`);
    const inicio = Date.now();
    const { status } = spawnSync(process.execPath, [path.join(__dirname, archivo)], { stdio: 'inherit' });
    resultados.push({ archivo, ok: status === 0, segundos: Math.round((Date.now() - inicio) / 1000) });
}

console.log('\n━━━━━━━━ Resumen ━━━━━━━━');
for (const r of resultados) console.log(`  ${r.ok ? 'ok    ' : 'FALLA '} ${r.archivo.padEnd(24)} ${r.segundos} s`);
const fallidas = resultados.filter((r) => !r.ok).length;
console.log(fallidas ? `\n${fallidas} archivo(s) con fallas` : '\nTodas las pruebas pasaron');
process.exit(fallidas ? 1 : 0);
