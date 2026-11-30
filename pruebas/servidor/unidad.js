// Reglas sueltas (formato, rutas, vigía), listas del maestro contra el SP y checking.
// El checking se hace dentro de una transacción que se deshace; usa 2 facturas temporales.
const u = require('../util');
const { r, assert, V } = u;
const { sql, consulta, ejecutarSP } = r('src/db/ejecutar');
const { obtenerPool } = r('src/db/pool');
const { resolverRuta } = r('src/servicios/rutas');
const { formatearHora, separarZonas, documentoValido } = r('src/utils/formato');
const { listarMaestro, pasoDeCasilla, zonasDelDocumento } = r('src/servicios/maestro.service');
const { detalleDocumento } = r('src/servicios/documento.service');
const { prepararChecking } = r('src/servicios/checking.service');
const { aplicarChecking } = r('src/repositorios/checking.repo');
const { documentosRetirados } = r('src/repositorios/retiro.repo');
const { crearVigia } = r('src/servicios/vigia');

const { prueba, terminar } = u.crearResultados();

(async () => {
    await u.verificarBasePruebas();

    console.log('== reglas');
    await prueba('hora sin ceros', () => { assert.equal(formatearHora('11:2'), '11:02'); assert.equal(formatearHora('9:45'), '09:45'); assert.equal(formatearHora(''), ''); });
    await prueba('zonas', () => assert.deepEqual(separarZonas('desconocido, Z2'), ['desconocido', 'Z2']));
    await prueba('documento válido / inválido', () => {
        assert.equal(documentoValido(' f009-0605294 '), 'F009-0605294');
        assert.throws(() => documentoValido("F009' OR 1=1"));
    });
    await prueba('ruta: cliente único', () => assert.deepEqual(resolverRuta([{ destino: 'X', dirent: 'unico', zona: 'NORTE', referencia: 'SAN  MIGUEL' }]), { asignada: true, zona: 'NORTE', referencia: 'SAN MIGUEL' }));
    await prueba('ruta: dirección igual (mayúsculas/espacios)', () => assert.equal(resolverRuta([
        { destino: 'Av. Militar 1727  - LINCE', dirent: 'OTRA', zona: 'A', referencia: '' },
        { destino: 'Av. Militar 1727  - LINCE', dirent: 'AV. MILITAR 1727 - LINCE', zona: 'SUR', referencia: 'LINCE' }]).zona, 'SUR'));
    await prueba('ruta: dirección recortada', () => assert.equal(resolverRuta([
        { destino: 'JR. LORETO 352 DPTO. 101 URB. RIVIERA DE MONTERRICO 2ET (ALT', dirent: 'JR. LORETO 352 DPTO. 101 URB. RIVIERA DE MONTERRICO 2ET (ALTURA CDRA 5)', zona: 'ESTE', referencia: 'SURCO' }]).zona, 'ESTE'));
    await prueba('ruta: sin zona asignada (indica la dirección)', () => assert.deepEqual(
        resolverRuta([{ destino: 'A', dirent: 'A', zona: '', referencia: '', dirid: 7 }]),
        { asignada: false, motivo: 'La dirección está registrada, pero aún no tiene ruta asignada.', dirid: 7 }));
    await prueba('ruta: dirección no registrada', () => assert.match(resolverRuta([{ destino: 'A', dirent: 'B', zona: 'X', referencia: 'Y' }]).motivo, /no está registrada/));
    await prueba('ruta: sin filas', () => assert.equal(resolverRuta(undefined).asignada, false));

    console.log('== avance por zona del maestro');
    const casilla = (imp, pick = 0, conf = 0, impUsr = '', pickUsr = '') => ({ marcada: 1, imp, pick, conf, impUsr, pickUsr });
    const sinMarcar = { marcada: 0, imp: 0, pick: 0, conf: 0, impUsr: '', pickUsr: '' };
    await prueba('paso de una zona', () => {
        assert.deepEqual([casilla(0), casilla(1), casilla(2, 1), casilla(2, 1, 1)].map(pasoDeCasilla), ['imprimir', 'impreso', 'picking', 'confirmado']);
    });
    await prueba('Principal: una entrada por zona, con quién hizo el paso', () => {
        const doc = { almacen: '01', casillas: { z1: sinMarcar, z2: casilla(1, 0, 0, 'ANA'), z3: sinMarcar, desconocido: casilla(2, 1, 1, 'ANA', 'LUIS') } };
        assert.deepEqual(zonasDelDocumento(doc), [
            { id: 'z2', nombre: 'Zona 2', paso: 'impreso', usuario: 'ANA' },
            { id: 'desconocido', nombre: 'Desconocido', paso: 'confirmado', usuario: 'LUIS' },
        ]);
    });
    await prueba('M&M: una sola "Zona única" con el paso más atrasado', () => {
        const doc = { almacen: '08', casillas: { z1: sinMarcar, z2: casilla(2, 1, 0, 'ANA', 'LUIS'), z3: sinMarcar, desconocido: casilla(1, 0, 0, 'ANA') } };
        assert.deepEqual(zonasDelDocumento(doc), [{ id: 'unica', nombre: 'Zona única', paso: 'impreso', usuario: 'ANA' }]);
    });

    console.log('== lista del maestro vs SP jc_documentos_maestro (mismos documentos, sin los retirados)');
    const retirados = await documentosRetirados();
    for (const [almacen, despacho, salidas] of [['ventanilla', 0, ['G']], ['principal', 1, ['G', 'L', 'P']], ['mym', 8, ['G', 'L', 'P']]]) {
        for (const salida of salidas) {
            await prueba(`${almacen} ${salida}`, async () => {
                const lista = await listarMaestro(almacen, salida);
                const delSP = async (mostrar) => (await ejecutarSP('jc_documentos_maestro', { despacho: [sql.Int, despacho], mostrar: [sql.VarChar, mostrar], salida: [sql.Char(1), salida] }))
                    .filter((f) => !retirados.has(f.documento));
                const nuevos = await delSP('nuevos');
                const ordenar = (docs) => [...docs].sort();
                assert.deepEqual(ordenar(lista.documentos.map((f) => f.documento)), ordenar(nuevos.map((f) => f.documento)), 'no son los mismos documentos');
                const enLista = new Set(nuevos.map((f) => f.documento));
                const listosSP = (await delSP('terminados')).filter((f) => Number(f.piking) === 1 && enLista.has(f.documento)).map((f) => f.documento);
                const listos = lista.documentos.filter((f) => f.etapa === 'listo').map((f) => f.documento);
                assert.deepEqual(ordenar(listos), ordenar(listosSP), 'listos para checking distintos');
                assert.equal(lista.conRuta, almacen !== 'ventanilla');
                const salidas = new Set(lista.documentos.map((f) => f.salida));
                if (almacen === 'ventanilla') assert.deepEqual([...salidas].filter((s) => s !== 'V'), []);
                else assert.ok(!salidas.has('V'), 'General no incluye Ventanilla');
                assert.ok(lista.documentos.every((f) => f.ruta === null || f.salida === 'L'), 'ruta solo en Local');
                const cuenta = (e) => lista.documentos.filter((f) => f.etapa === e).length;
                return `${lista.documentos.length} documentos · sin empezar ${cuenta('sin-empezar')} · en proceso ${cuenta('en-proceso')} · listos ${listos.length}`;
            });
        }
    }
    await prueba('almacén inválido rechazado', () => assert.throws(() => listarMaestro('hack', 'G'), /Almacén no válido/));
    await prueba('salida inválida rechazada', () => assert.throws(() => listarMaestro('principal', "G'"), /Salida no válida/));

    // ---------- facturas temporales: una lista para checking y otra con zonas pendientes
    const [listo, pendiente] = await u.facturasLibres(2, { desde: 'antiguas' });
    try {
        await u.programar(listo, { despacho: 4 });
        await u.programar(pendiente, { despacho: 4 });
        await consulta('update tbl01_api_programar set piking = 1 where documento = @d', { d: V(listo.documento) });

        console.log('== detalle');
        await prueba('detalle de un documento', async () => {
            const d = await detalleDocumento(listo.documento);
            assert.equal(d.documento, listo.documento); assert.ok(d.items.length > 0, 'sin artículos');
            assert.equal(d.listoParaChecking, true);
            return `${d.cliente} | ${d.despacho} | ${d.items.length} artículos`;
        });
        await prueba('detalle inexistente', () => assert.rejects(detalleDocumento('F999-0000000'), /No se encontró/));

        console.log('== checking (en una transacción que se deshace)');
        const conTx = async (fn) => {
            const tx = new sql.Transaction(await obtenerPool());
            await tx.begin();
            try { return await fn(tx); } finally { await tx.rollback(); }
        };
        await prueba('rechaza documento con zonas sin confirmar', () => conTx((tx) => assert.rejects(prepararChecking(tx, pendiente.documento), /zonas sin confirmar/)));
        const estadoDe = (tx) => consulta(`
            select p.cheking, c.ventanilla, c.loca_provincia, c.usr, e.estado, em.embalado, k.desconocido_pick
            from tbl01_api_programar p
            left join tbl01_api_almacen_documento_checking c on c.documento = p.documento
            left join tbl01_api_documento_estado e on e.documento = p.documento
            left join tbl01_api_despacho_embalados em on em.documento = p.documento
            left join tbl01_api_almacen_documento_piking k on k.documento = p.documento
            where p.documento = @d`, { d: V(listo.documento) }, tx ? { tx } : {});
        const antes = (await estadoDe())[0];
        await prueba('checking completo (registro 1, usuario y estado)', () => conTx(async (tx) => {
            const prep = await prepararChecking(tx, listo.documento);
            await aplicarChecking(tx, { documento: listo.documento, zonas: prep.zonas, identificador: prep.identificador, usuario: 'PRUEBA' });
            const durante = (await estadoDe(tx))[0];
            assert.equal(durante.cheking, 1); assert.equal(durante.usr, 'PRUEBA'); assert.equal(durante.estado, 'CHECKING TERMINADO');
            assert.equal(durante.embalado, 0); assert.ok(durante.ventanilla === 1 || durante.loca_provincia === 1);
            assert.equal(durante.desconocido_pick, 2);
        }));
        await prueba('rechaza documento ya checkeado', () => conTx(async (tx) => {
            await consulta('update tbl01_api_programar set cheking = 1 where documento = @d', { d: V(listo.documento) }, { tx });
            await assert.rejects(prepararChecking(tx, listo.documento), /ya fue registrado/);
        }));
        await prueba('la transacción deshecha dejó todo igual', async () => assert.deepEqual((await estadoDe())[0], antes));
    } finally {
        const quedan = await u.quitarDeApp([listo.documento, pendiente.documento]);
        await prueba('limpieza de facturas temporales', () => assert.equal(quedan, 0));
    }

    console.log('== vigía (huella simulada)');
    await prueba('avisa cuando cambia la huella y hay oyentes', async () => {
        const emitidos = [];
        let huella = 'a'; let oyentes = 1; let olvidos = 0;
        const nsp = { adapter: { rooms: { get: () => ({ size: oyentes }) } }, to: () => ({ emit: (ev) => emitidos.push(ev) }) };
        const v = crearVigia({ nsp, obtenerHuella: async () => huella, alDetectarCambio: () => olvidos++ });
        await v.revisar(); assert.equal(emitidos.length, 1, 'sin huella previa avisa (no sabe si algo cambió)');
        await v.revisar(); assert.equal(emitidos.length, 1, 'sin cambios no avisa');
        huella = 'b'; await v.revisar(); assert.equal(emitidos.length, 2, 'cambio -> avisa');
        assert.equal(olvidos, 2, 'cada cambio externo descarta las listas en caché');
        oyentes = 0; huella = 'c'; await v.revisar(); assert.equal(emitidos.length, 2, 'sin oyentes no consulta');
        oyentes = 1; await v.revisar(); assert.equal(emitidos.length, 3, 'vuelve alguien tras un rato sin nadie -> avisa');
        await v.revisar(); assert.equal(emitidos.length, 3, 'luego solo avisa si cambia');
        await v.cambioPropio(); assert.equal(emitidos.length, 4, 'cambio propio avisa');
        await v.revisar(); assert.equal(emitidos.length, 4, 'y no avisa dos veces el mismo cambio');
    });
    await prueba('huella real de la base', async () => { const h = await r('src/repositorios/maestro.repo').huellaDocumentos(); assert.match(h, /^\d+:/); });

    terminar();
})().catch((e) => { console.error('ERROR', e); process.exit(1); });
