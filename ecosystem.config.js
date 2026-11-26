// Configuración de pm2 para el servidor (ver DESPLIEGUE.md):  pm2 start ecosystem.config.js
//
// UNA sola instancia (fork, no cluster): la cola de acciones, el vigía y las salas de Socket.IO viven en
// la memoria del proceso. Con varias instancias los equipos dejarían de sincronizarse entre sí.
// El puerto (3006) y la base de datos se leen del archivo .env.
module.exports = {
    apps: [{
        name: 'almacen',
        script: 'index.js',
        cwd: __dirname,
        exec_mode: 'fork',
        instances: 1,
        autorestart: true,
        max_memory_restart: '500M',
        kill_timeout: 8000, // da tiempo a terminar la acción en curso antes de apagar
        time: true, // fecha y hora en cada línea del log
        env: { NODE_ENV: 'production' },
    }],
};
