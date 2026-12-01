// App completa (HTTP + Socket.IO): rutas, redirección de /v2, eventos, claves y avisos en tiempo real.
// Las transacciones se deshacen (la BD no cambia); usa 2 facturas temporales.
const u = require('../util');
const { r, assert, V, URL_APP, esperar } = u;

u.transaccionesSinConfirmar();
const { consulta } = r('src/db/ejecutar');
const { prueba, terminar } = u.crearResultados();

(async () => {
    await u.iniciarApp();
    await u.verificarBasePruebas();
    const clave = await u.claveDe('CARLOS'); // no se imprime
    const [listo, pendiente, dosZonas] = await u.facturasLibres(3, { desde: 'antiguas' });
    const a = u.cliente();
    const b = u.cliente();
    try {
        await u.programar(listo, { despacho: 4 });
        await u.programar(pendiente, { despacho: 4 });
        await u.programar(dosZonas, { despacho: 4, zonas: ['Z1', 'Z2'] });
        await consulta('update tbl01_api_programar set piking = 1 where documento = @d', { d: V(listo.documento) });

        console.log('== HTTP');
        for (const ruta of ['/', '/js/main.js', '/js/vistas/documento.js', '/js/ui/hojaPicking.js', '/css/app.css', '/img/logo.png',
            '/vendor/jsbarcode/JsBarcode.all.min.js', '/socket.io/socket.io.esm.min.js']) {
            await prueba(`GET ${ruta}`, async () => assert.equal((await fetch(URL_APP + ruta)).status, 200));
        }
        await prueba('los enlaces viejos /v2 redirigen a la raíz', async () => {
            for (const [desde, hacia] of [['/v2', '/'], ['/v2/', '/'], ['/v2/js/main.js', '/js/main.js']]) {
                const x = await fetch(URL_APP + desde, { redirect: 'manual' });
                assert.equal(x.status, 301, desde); assert.equal(x.headers.get('location'), hacia, desde);
            }
        });
        await prueba('la versión anterior ya no se sirve', async () => assert.equal((await fetch(`${URL_APP}/scripts/despacho.js`)).status, 404));

        console.log('== eventos');
        await a.conectar();
        await b.conectar();
        await prueba('vista inválida -> VISTA_INVALIDA', async () => assert.equal((await a.pedir('vista:entrar', { vista: 'x' })).error.codigo, 'VISTA_INVALIDA'));
        await prueba('maestro:listar principal G', async () => {
            const x = await a.pedir('maestro:listar', { almacen: 'principal', salida: 'G' });
            assert.equal(x.ok, true); assert.ok(x.data.documentos.length > 0); assert.equal(x.data.conRuta, true);
        });
        await prueba('maestro:listar ventanilla (sin ruta)', async () => {
            const x = await a.pedir('maestro:listar', { almacen: 'ventanilla', salida: 'G' });
            assert.equal(x.ok, true); assert.equal(x.data.conRuta, false);
        });
        await prueba('maestro:listar almacén inválido -> error claro', async () => assert.equal((await a.pedir('maestro:listar', { almacen: 'x', salida: 'G' })).error.codigo, 'ALMACEN_INVALIDO'));
        await prueba('documento:detalle', async () => {
            const x = await a.pedir('documento:detalle', { documento: listo.documento });
            assert.equal(x.ok, true); assert.ok(x.data.items.length > 0);
        });
        await prueba('documento:detalle con inyección -> rechazado', async () => assert.equal((await a.pedir('documento:detalle', { documento: "F009' OR 1=1--" })).error.codigo, 'DOCUMENTO_INVALIDO'));
        await prueba('zona:listar z1', async () => assert.equal((await a.pedir('zona:listar', { zona: 'z1' })).ok, true));
        await prueba('zona:listar zona inválida -> ZONA_INVALIDA', async () => assert.equal((await a.pedir('zona:listar', { zona: 'z9' })).error.codigo, 'ZONA_INVALIDA'));
        await prueba('checking sin clave -> CLAVE_REQUERIDA', async () => assert.equal((await a.pedir('maestro:checking', { documento: listo.documento })).error.codigo, 'CLAVE_REQUERIDA'));
        await prueba('checking con clave incorrecta -> CLAVE_INVALIDA', async () => assert.equal((await a.pedir('maestro:checking', { documento: listo.documento, clave: '000000000-no-existe' })).error.codigo, 'CLAVE_INVALIDA'));
        await prueba('checking con zonas pendientes -> FALTAN_ZONAS', async () => assert.equal((await a.pedir('maestro:checking', { documento: pendiente.documento, clave })).error.codigo, 'FALTAN_ZONAS'));

        console.log('== checking (se deshace) y aviso a otro equipo');
        let avisos = 0;
        b.socket.on('documentos:actualizado', () => { avisos++; });
        await b.pedir('vista:entrar', { vista: 'principal' });
        await esperar(5500); // deja pasar el primer aviso del vigía (sin huella previa)
        avisos = 0;
        await prueba(`maestro:checking ${listo.documento}`, async () => {
            const x = await a.pedir('maestro:checking', { documento: listo.documento, clave });
            assert.equal(x.ok, true, JSON.stringify(x)); assert.equal(x.data.aDespacho, true);
        });
        await esperar(300);
        await prueba('el otro equipo (en Principal) recibió el aviso al instante', () => assert.ok(avisos >= 1));
        await prueba('la base quedó igual (transacción deshecha)', async () => {
            const [f] = await consulta('select cheking from tbl01_api_programar where documento=@d', { d: V(listo.documento) });
            assert.equal(f.cheking, 0);
        });

        console.log('== dos zonas trabajan el mismo documento a la vez (se deshace)');
        await prueba('Zona 1 y Zona 2 imprimen su parte en el mismo instante: las dos pueden', async () => {
            const [z1, z2] = await Promise.all([
                a.pedir('zona:imprimir', { documento: dosZonas.documento, zona: 'z1', clave }),
                b.pedir('zona:imprimir', { documento: dosZonas.documento, zona: 'z2', clave }),
            ]);
            assert.equal(z1.ok, true, JSON.stringify(z1.error)); assert.equal(z2.ok, true, JSON.stringify(z2.error));
        });

        console.log('== bloqueo de clave');
        await prueba('5 claves malas -> CLAVE_BLOQUEADA', async () => {
            let ultimo;
            for (let i = 0; i < 6; i++) ultimo = await a.pedir('maestro:checking', { documento: listo.documento, clave: `mala${i}` });
            assert.equal(ultimo.error.codigo, 'CLAVE_BLOQUEADA');
        });
    } finally {
        a.cerrar(); b.cerrar();
        const quedan = await u.quitarDeApp([listo.documento, pendiente.documento, dosZonas.documento]);
        await prueba('limpieza de facturas temporales', () => assert.equal(quedan, 0));
    }
    terminar();
})().catch((e) => { console.error('ERROR', e); process.exit(1); });
