// Almacén: servidor web (Express) + tiempo real (Socket.IO).
//
// La app está en public/ (pantallas) y src/ (servidor). Durante la migración convivió con la versión
// anterior bajo /v2; por eso su namespace de Socket.IO y su carpeta de eventos se siguen llamando "v2".
// Configuración en .env (ver .env.example). Producción: ver DESPLIEGUE.md.
const path = require('node:path');
const { createServer } = require('node:http');
const express = require('express');
const { Server } = require('socket.io');
const { puerto } = require('./src/config/env');
const { registrarV2 } = require('./src/sockets/v2');
const { cerrarPool } = require('./src/db/pool');

const app = express();
const server = createServer(app);
// connectionStateRecovery: si un equipo pierde la red un momento, al volver recupera su sala y los avisos
const io = new Server(server, { connectionStateRecovery: {} });

// Enlaces guardados de cuando la app estaba en /v2: redirigen a la raíz (el navegador conserva el #/pantalla)
app.get(/^\/v2(\/.*)?$/, (req, res) => res.redirect(301, req.params[0] && req.params[0] !== '/' ? req.params[0] : '/'));

app.use(express.static(path.join(__dirname, 'public')));
// librería de código de barras para la hoja de picking (se imprime desde el navegador)
app.use('/vendor/jsbarcode', express.static(path.join(__dirname, 'node_modules', 'jsbarcode', 'dist')));

registrarV2(io);

server.listen(puerto, () => console.log(`[almacen] servidor en http://localhost:${puerto}/`));

// Apagado ordenado (pm2 stop/reload, Ctrl+C): deja de aceptar equipos, termina lo pendiente y cierra la BD.
let apagando = false;
async function apagar(senal) {
    if (apagando) return;
    apagando = true;
    console.log(`[almacen] ${senal}: apagando…`);
    const limite = setTimeout(() => process.exit(0), 7000);
    limite.unref();
    io.close();
    await new Promise((resolver) => server.close(resolver));
    await cerrarPool().catch(() => {});
    process.exit(0);
}
process.on('SIGINT', () => apagar('SIGINT'));
process.on('SIGTERM', () => apagar('SIGTERM'));

module.exports = { server };
