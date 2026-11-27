// Zonas: listas, imprimir → picking → confirmar, documento de 2 zonas y M&M zona única.
// 4 facturas temporales; las acciones corren en UNA transacción que se deshace al final.
const u = require('../util');
const { r, assert, V } = u;
const ejecutar = r('src/db/ejecutar');
const { sql, consulta } = ejecutar;
const { obtenerPool } = r('src/db/pool');

// las acciones comparten una transacción que nunca se confirma (se carga ANTES que el servicio)
let txCompartida = null;
ejecutar.enTransaccion = async (fn) => fn(txCompartida);
const zonas = r('src/servicios/zonas.service');
const zonasRepo = r('src/repositorios/zonas.repo');

const { prueba, rechaza, terminar } = u.crearResultados();

async function foto(docs) {
    const p = (t) => consulta(`select * from ${t} where documento in (${docs.map((_, i) => `@d${i}`).join(',')}) order by documento`,
        Object.fromEntries(docs.map((d, i) => [`d${i}`, V(d)])));
    return JSON.stringify({
        programar: await p('tbl01_api_programar'), impreso: await p('tbl01_api_almacen_documento_impreso'),
        piking: await p('tbl01_api_almacen_documento_piking'), estado: await p('tbl01_api_documento_estado'),
        tiempos: await p('tbl01_api_documento_tiempos'),
    });
}
const enTx = (texto, params) => consulta(texto, params, { tx: txCompartida });
const fila = async (doc) => (await enTx(`select p.piking, i.*, k.z2_pick, k.desconocido_pick, k.z2_conf, k.desconocido_conf,
        k.cantidad_pick, k.cantidad_conf, k.z2_usr as pick_z2_usr, e.estado
        from tbl01_api_programar p join tbl01_api_almacen_documento_impreso i on i.documento=p.documento
        join tbl01_api_almacen_documento_piking k on k.documento=p.documento left join tbl01_api_documento_estado e on e.documento=p.documento
        where p.documento=@d`, { d: V(doc) }))[0];

(async () => {
    await u.verificarBasePruebas();
    const facturas = await u.facturasLibres(4, { desde: 'antiguas' });
    const [z2, multi, mym, impreso] = facturas.map((f) => f.documento);
    console.log(`   facturas temporales: Z2=${z2} Z2+desconocido=${multi} M&M=${mym} ya impresa=${impreso}`);
    try {
        await u.programar(facturas[0], { zonas: ['Z2'] });
        await u.programar(facturas[1], { zonas: ['Z2', 'desconocido'] });
        await u.programar(facturas[2], { almacen: '08', zonas: ['Z2'] });
        await u.programar(facturas[3], { zonas: ['desconocido'] });
        // la última ya impresa (de verdad: se confirma) para probar reimprimir
        {
            const tx = new sql.Transaction(await obtenerPool());
            await tx.begin();
            await zonasRepo.marcarImpreso(tx, impreso, 'desconocido', 'PRUEBA');
            await tx.commit();
        }

        console.log('== listas');
        for (const z of ['z1', 'z2', 'z3', 'desconocido', 'mym']) {
            await prueba(`listar ${z}`, async () => {
                const l = await zonas.listarZona(z);
                const docs = [...l.imprimir, ...l.impresos, ...l.picking].map((d) => d.documento);
                if (docs.length) {
                    const alm = await consulta(`select distinct almacen from tbl01_api_programar where documento in (${docs.map((_, i) => `@d${i}`).join(',')})`,
                        Object.fromEntries(docs.map((d, i) => [`d${i}`, V(d)])));
                    assert.deepEqual(alm.map((a) => a.almacen), [z === 'mym' ? '08' : '01'], 'mezcla almacenes');
                }
                return `imprimir=${l.imprimir.length} impresos=${l.impresos.length} picking=${l.picking.length}`;
            });
        }
        await prueba('Z2 lista las temporales donde corresponde', async () => {
            const l = await zonas.listarZona('z2');
            assert.ok(l.imprimir.some((d) => d.documento === z2) && l.imprimir.some((d) => d.documento === multi));
            assert.ok(![...l.imprimir, ...l.impresos].some((d) => d.documento === mym), 'M&M no debe aparecer en el Principal');
            assert.ok((await zonas.listarZona('mym')).imprimir.some((d) => d.documento === mym));
        });
        await prueba('zona inválida', () => assert.throws(() => zonas.listarZona('Z9'), /Zona no válida/));

        const antes = await foto([z2, multi, mym]);

        console.log('== reimprimir (solo lectura)');
        await prueba('reimprimir una hoja ya impresa', async () => {
            const x = await zonas.reimprimir({ documento: impreso, zona: 'desconocido' });
            assert.equal(x.hoja.reimpresion, true); assert.ok(x.hoja.articulos.length > 0);
            assert.ok(x.hoja.articulos.every((a) => typeof a.partNumber === 'string'), 'cada artículo trae su part number (Usr_001)');
            const conPn = x.hoja.articulos.filter((a) => a.partNumber).length;
            return `${x.hoja.articulos.length} artículos (${conPn} con part number), impresa por "${x.hoja.impresoPor}"`;
        });
        await prueba('reimprimir algo no impreso -> NO_IMPRESO', () => rechaza(zonas.reimprimir({ documento: z2, zona: 'z2' }), 'NO_IMPRESO'));

        txCompartida = new sql.Transaction(await obtenerPool());
        await txCompartida.begin();
        try {
            console.log(`== recorrido Zona 2 (una sola zona): ${z2}`);
            await prueba('picking antes de imprimir -> NO_IMPRESO', () => rechaza(zonas.iniciarPicking({ documento: z2, zona: 'z2', usuario: 'PRUEBA' }), 'NO_IMPRESO'));
            await prueba('imprimir en zona equivocada (z1) -> OTRA_ZONA', () => rechaza(zonas.imprimir({ documento: z2, zona: 'z1', usuario: 'PRUEBA' }), 'OTRA_ZONA'));
            await prueba('imprimir desde M&M -> OTRO_ALMACEN', () => rechaza(zonas.imprimir({ documento: z2, zona: 'mym', usuario: 'PRUEBA' }), 'OTRO_ALMACEN'));
            await prueba('imprimir z2', async () => {
                const x = await zonas.imprimir({ documento: z2, zona: 'z2', usuario: 'PRUEBA' });
                const f = await fila(z2);
                assert.equal(f.z2_imp, 1); assert.equal(f.z2_usr, 'PRUEBA'); assert.equal(f.estado, 'IMPRESO Z2');
                return `hoja ${x.hoja.zona}: ${x.hoja.articulos.length} artículos, ${x.hoja.totalUnidades} unid.`;
            });
            await prueba('imprimir otra vez -> YA_IMPRESO', () => rechaza(zonas.imprimir({ documento: z2, zona: 'z2', usuario: 'PRUEBA' }), 'YA_IMPRESO'));
            await prueba('confirmar antes del picking -> SIN_PICKING', () => rechaza(zonas.confirmarPicking({ documento: z2, zona: 'z2' }), 'SIN_PICKING'));
            await prueba('picking z2', async () => {
                await zonas.iniciarPicking({ documento: z2, zona: 'z2', usuario: 'PRUEBA2' });
                const f = await fila(z2);
                assert.equal(f.z2_imp, 2); assert.equal(f.z2_pick, 1); assert.equal(f.pick_z2_usr, 'PRUEBA2'); assert.equal(f.estado, 'PICKING INICIADO Z2');
            });
            await prueba('picking otra vez -> YA_EN_PICKING', () => rechaza(zonas.iniciarPicking({ documento: z2, zona: 'z2', usuario: 'X' }), 'YA_EN_PICKING'));
            await prueba('confirmar z2 (su única zona) -> listo para checking', async () => {
                const x = await zonas.confirmarPicking({ documento: z2, zona: 'z2' });
                const f = await fila(z2);
                assert.equal(f.z2_conf, 1); assert.equal(x.completo, true); assert.equal(f.piking, 1); assert.equal(f.estado, 'PICKING TERMINADO');
            });
            await prueba('confirmar otra vez -> YA_CONFIRMADO', () => rechaza(zonas.confirmarPicking({ documento: z2, zona: 'z2' }), 'YA_CONFIRMADO'));

            console.log(`== documento de 2 zonas: ${multi}`);
            await prueba('z2 completo -> espera la otra zona', async () => {
                const h = await zonas.imprimir({ documento: multi, zona: 'z2', usuario: 'PRUEBA' });
                await zonas.iniciarPicking({ documento: multi, zona: 'z2', usuario: 'PRUEBA' });
                const x = await zonas.confirmarPicking({ documento: multi, zona: 'z2' });
                const f = await fila(multi);
                assert.equal(x.completo, false); assert.equal(f.piking, 0); assert.match(f.estado, /ZONA Z2 TERMINADA/);
                return `hoja z2: ${h.hoja.articulos.length} de ${h.hoja.totalArticulosDocumento} artículos`;
            });
            await prueba('desconocido completo -> listo para checking', async () => {
                await zonas.imprimir({ documento: multi, zona: 'desconocido', usuario: 'PRUEBA' });
                await zonas.iniciarPicking({ documento: multi, zona: 'desconocido', usuario: 'PRUEBA' });
                const x = await zonas.confirmarPicking({ documento: multi, zona: 'desconocido' });
                const f = await fila(multi);
                assert.equal(x.completo, true); assert.equal(f.piking, 1); assert.equal(f.estado, 'PICKING TERMINADO');
            });

            console.log(`== M&M zona única: ${mym}`);
            await prueba('M&M desde una zona del Principal -> OTRO_ALMACEN', () => rechaza(zonas.imprimir({ documento: mym, zona: 'z2', usuario: 'PRUEBA' }), 'OTRO_ALMACEN'));
            await prueba('M&M imprimir + picking + confirmar -> listo para checking', async () => {
                const h = await zonas.imprimir({ documento: mym, zona: 'mym', usuario: 'PRUEBA' });
                await zonas.iniciarPicking({ documento: mym, zona: 'mym', usuario: 'PRUEBA' });
                const x = await zonas.confirmarPicking({ documento: mym, zona: 'mym' });
                const f = await fila(mym);
                assert.equal(x.completo, true); assert.equal(f.piking, 1);
                return `hoja "${h.hoja.zona}": ${h.hoja.articulos.length} de ${h.hoja.totalArticulosDocumento} artículos`;
            });
        } finally {
            await txCompartida.rollback();
            txCompartida = null;
        }
        await prueba('la transacción deshecha dejó los datos exactamente igual', async () => assert.equal(await foto([z2, multi, mym]), antes));
    } finally {
        const quedan = await u.quitarDeApp(facturas.map((f) => f.documento));
        await prueba('limpieza de facturas temporales', () => assert.equal(quedan, 0));
    }
    terminar();
})().catch((e) => { console.error('ERROR', e); process.exit(1); });
