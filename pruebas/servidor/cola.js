// Cola de transacciones y reintento por deadlock (src/db/ejecutar.js). Solo hace "select" en transacciones.
const u = require('../util');
const { r, assert, esperar } = u;
const { enTransaccion, consulta } = r('src/db/ejecutar');

const { prueba, terminar } = u.crearResultados();
const deadlock = () => Object.assign(new Error('Transaction was deadlocked'), { number: 1205 });

(async () => {
    await u.verificarBasePruebas();
    await prueba('las transacciones corren de a una, en orden de llegada', async () => {
        let activas = 0; let maxActivas = 0; const orden = [];
        await Promise.all([1, 2, 3, 4, 5].map((i) => enTransaccion(async (tx) => {
            activas++; maxActivas = Math.max(maxActivas, activas);
            await consulta('select 1 x', {}, { tx }); await esperar(30);
            orden.push(i); activas--;
        })));
        assert.equal(maxActivas, 1);
        assert.deepEqual(orden, [1, 2, 3, 4, 5]);
    });
    await prueba('deadlock -> se reintenta y termina bien', async () => {
        let intentos = 0;
        const x = await enTransaccion(async () => { if (++intentos < 3) throw deadlock(); return 'ok'; });
        assert.equal(x, 'ok'); assert.equal(intentos, 3);
    });
    await prueba('deadlock persistente -> se rinde al tercer intento', async () => {
        let intentos = 0;
        await assert.rejects(enTransaccion(async () => { intentos++; throw deadlock(); }), /deadlocked/);
        assert.equal(intentos, 3);
    });
    await prueba('otro error (p.ej. validación) -> no se reintenta', async () => {
        let intentos = 0;
        await assert.rejects(enTransaccion(async () => { intentos++; throw new Error('YA_IMPRESO'); }), /YA_IMPRESO/);
        assert.equal(intentos, 1);
    });
    await prueba('la cola sigue funcionando después de errores', async () => {
        assert.equal(await enTransaccion(async (tx) => (await consulta('select 7 x', {}, { tx }))[0].x), 7);
    });
    terminar();
})().catch((e) => { console.error('ERROR', e); process.exit(1); });
