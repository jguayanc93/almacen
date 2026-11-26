// Despacho: listas contra el SP, check de despacho → embalar, y tiempos.
// 2 facturas temporales (Principal Local con checking hecho; Provincia sin checking).
// Las acciones corren en UNA transacción que se deshace al final.
const u = require('../util');
const { r, assert, V } = u;
const ejecutar = r('src/db/ejecutar');
const { sql, consulta, ejecutarSP } = ejecutar;
const { obtenerPool } = r('src/db/pool');

let txCompartida = null;
ejecutar.enTransaccion = async (fn) => fn(txCompartida); // se carga ANTES que el servicio
const despacho = r('src/servicios/despacho.service');
const tiempos = r('src/repositorios/tiempos.repo');
const { documentosRetirados } = r('src/repositorios/retiro.repo');

const { prueba, rechaza, terminar } = u.crearResultados();
const enTx = (texto, params) => consulta(texto, params, { tx: txCompartida });

(async () => {
    await u.verificarBasePruebas();
    const facturas = await u.facturasLibres(2, { desde: 'antiguas' });
    const [local, provincia] = facturas.map((f) => f.documento);
    console.log(`   facturas temporales: Local con checking=${local} · Provincia sin checking=${provincia}`);
    try {
        await u.programar(facturas[0], { despacho: 3 });
        await u.programar(facturas[1], { despacho: 4 });
        await consulta('update tbl01_api_programar set piking = 1, cheking = 1 where documento = @d', { d: V(local) });

        console.log('== listas vs SP de la versión anterior (sin los retirados)');
        const retirados = await documentosRetirados();
        for (const [almacen, alm, salida] of [['principal', 1, 'L'], ['principal', 1, 'P'], ['mym', 8, 'L'], ['mym', 8, 'P']]) {
            await prueba(`${almacen} ${salida}`, async () => {
                const l = await despacho.listarDespacho(almacen, salida);
                const sp = async (m) => (await ejecutarSP('jc_documentos_despacho_maestro', { alm: [sql.Int, alm], mostrar: [sql.VarChar, m], salida: [sql.Char(1), salida] }))
                    .map((f) => f.documento).filter((d) => !retirados.has(d)).sort();
                assert.deepEqual(l.check.map((f) => f.documento).sort(), await sp('check'), 'check distinto');
                assert.deepEqual(l.embalar.map((f) => f.documento).sort(), await sp('embalados'), 'embalar distinto');
                const nuevosSP = await sp('nuevos');
                assert.ok(nuevosSP.every((d) => l.porLlegar.some((f) => f.documento === d)), '"Por llegar" no incluye todos los "nuevos" del SP');
                return `por llegar=${l.porLlegar.length} check=${l.check.length} embalar=${l.embalar.length}`;
            });
        }
        await prueba('la temporal de Local espera el check; la de Provincia sigue por llegar', async () => {
            assert.ok((await despacho.listarDespacho('principal', 'L')).check.some((f) => f.documento === local));
            assert.ok((await despacho.listarDespacho('principal', 'P')).porLlegar.some((f) => f.documento === provincia));
        });
        await prueba('pantalla inválida', () => assert.throws(() => despacho.listarDespacho('principal', 'G'), /no válida/));

        txCompartida = new sql.Transaction(await obtenerPool());
        await txCompartida.begin();
        try {
            console.log(`== recorrido ${local} (Principal Local)`);
            // fila de tiempos con un checking de almacén ya registrado
            await enTx("insert into tbl01_api_documento_tiempos(documento, impresion, hora_imp, checking, hora_check) values (@d, 1, '2026-01-01 08:00', 1, '2026-01-01 10:00')", { d: V(local) });
            const L = { documento: local, almacen: 'principal', salida: 'L', usuario: 'PRUEBA' };
            await prueba('desde Principal Provincia -> OTRA_PANTALLA', () => rechaza(despacho.checkDespacho({ ...L, salida: 'P' }), 'OTRA_PANTALLA'));
            await prueba('desde M&M Local -> OTRA_PANTALLA', () => rechaza(despacho.checkDespacho({ ...L, almacen: 'mym' }), 'OTRA_PANTALLA'));
            await prueba('embalar antes del check -> FALTA_CHECK_DESPACHO', () => rechaza(despacho.embalar(L), 'FALTA_CHECK_DESPACHO'));
            await prueba('check de despacho (no pisa la hora del checking de almacén)', async () => {
                await despacho.checkDespacho(L);
                const [f] = await enTx(`select c.checkeado, c.usr, s.estado, convert(varchar, t.hora_check, 120) hora_check, t.despachocheck, t.hora_despachocheck
                    from tbl01_api_despacho_checking c join tbl01_api_documento_estado s on s.documento=c.documento
                    join tbl01_api_documento_tiempos t on t.documento=c.documento where c.documento=@d`, { d: V(local) });
                assert.equal(f.checkeado, 1); assert.equal(f.usr, 'PRUEBA'); assert.equal(f.estado, 'CHECK DESPACHO');
                assert.equal(f.hora_check, '2026-01-01 10:00:00', 'pisó la hora del checking de almacén');
                assert.equal(f.despachocheck, 1); assert.ok(f.hora_despachocheck, 'sin hora de check de despacho');
            });
            await prueba('check otra vez -> YA_CHECK', () => rechaza(despacho.checkDespacho(L), 'YA_CHECK'));
            await prueba('embalar', async () => {
                await despacho.embalar({ ...L, usuario: 'PRUEBA2' });
                const [f] = await enTx(`select c.checkeado, e.embalado, e.em_usr, s.estado, t.embalado t_embalado, t.hora_embalado
                    from tbl01_api_despacho_checking c join tbl01_api_despacho_embalados e on e.documento=c.documento
                    join tbl01_api_documento_estado s on s.documento=c.documento join tbl01_api_documento_tiempos t on t.documento=c.documento
                    where c.documento=@d`, { d: V(local) });
                assert.equal(f.checkeado, 2); assert.equal(f.embalado, 1); assert.equal(f.em_usr, 'PRUEBA2'); assert.equal(f.estado, 'EMBALADO');
                assert.equal(f.t_embalado, 1); assert.ok(f.hora_embalado);
            });
            await prueba('embalar otra vez -> YA_EMBALADO', () => rechaza(despacho.embalar(L), 'YA_EMBALADO'));
            await prueba('check sobre un embalado (pantalla vieja) -> YA_EMBALADO, no retrocede', () => rechaza(despacho.checkDespacho(L), 'YA_EMBALADO'));
            await prueba('sin checking de almacén -> FALTA_CHECKING', () => rechaza(despacho.checkDespacho({ documento: provincia, almacen: 'principal', salida: 'P', usuario: 'X' }), 'FALTA_CHECKING'));

            console.log('== tiempos: una fila por documento');
            await prueba('dejarUnaFila conserva la primera impresión', async () => {
                await enTx("insert into tbl01_api_documento_tiempos(documento, impresion, hora_imp) values (@d, 1, '2026-02-01 09:00'), (@d, 1, '2026-02-01 08:30'), (@d, 1, '2026-02-01 11:00')", { d: V('PRUEBA-0001') });
                await tiempos.dejarUnaFila(txCompartida, 'PRUEBA-0001');
                const filas = await enTx('select convert(varchar, hora_imp, 120) h from tbl01_api_documento_tiempos where documento=@d', { d: V('PRUEBA-0001') });
                assert.deepEqual(filas.map((f) => f.h), ['2026-02-01 08:30:00']);
            });
        } finally {
            await txCompartida.rollback();
            txCompartida = null;
        }
        await prueba('la transacción deshecha dejó el documento sin check de despacho', async () => {
            const [f] = await consulta('select checkeado from tbl01_api_despacho_checking where documento=@d', { d: V(local) });
            assert.equal(f.checkeado, 0);
        });
    } finally {
        const quedan = await u.quitarDeApp(facturas.map((f) => f.documento));
        await prueba('limpieza de facturas temporales', () => assert.equal(quedan, 0));
    }
    terminar();
})().catch((e) => { console.error('ERROR', e); process.exit(1); });
