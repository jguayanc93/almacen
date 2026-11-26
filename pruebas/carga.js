// Prueba de carga y sincronización: muchos equipos con pantallas distintas abiertas a la vez.
//   npm run prueba:carga           -> 30 equipos simulados + 4 navegadores Chrome
//   npm run prueba:carga -- 60     -> 30 + 60 equipos más (en Zona Desconocido, Principal Provincia y Despacho)
//
// Usa 5 facturas temporales que recorren el flujo con acciones REALES (se confirman) y al final se quitan de
// la app con jc_limpiar_documento_tablas_almacen 'retirar'. Mide cuánto tarda cada pantalla en mostrar cada cambio.
const u = require('./util');
const { r, V, URL_APP, esperar } = u;

const EXTRA = Number(process.argv[2] ?? 0);
const ejecutar = r('src/db/ejecutar');
// la prueba usa las funciones originales; las de la app se envuelven para contar sus consultas a la BD
const bd = { consulta: ejecutar.consulta, enTransaccion: ejecutar.enTransaccion };
let consultasApp = 0;
for (const f of ['consulta', 'ejecutarSP', 'ejecutarSPMultiple']) {
    const original = ejecutar[f];
    ejecutar[f] = (...a) => { consultasApp++; return original(...a); };
}
const zonasRepo = r('src/repositorios/zonas.repo');
const { ok, terminar } = u.crearResultados();

// ---------------------------------------------------------------- equipo simulado (como el navegador)
function dispositivo(nombre, vista, evento, payload) {
    const { io } = require('socket.io-client');
    const socket = io(`${URL_APP}/v2`, { transports: ['websocket'], forceNew: true, autoConnect: false, reconnection: false });
    const d = { nombre, vista, datos: null, errores: [], tiempos: [], fueCortado: false };
    let espera = null; let cargando = false; let otraVez = false; let alConectar = null;

    d.pedir = async (ev, pl, timeout = 15000) => {
        if (!socket.connected) return { ok: false, error: { codigo: 'SIN_CONEXION' } };
        try { return await socket.timeout(timeout).emitWithAck(ev, pl); } catch { return { ok: false, error: { codigo: socket.connected ? 'TIMEOUT' : 'DESCONECTADO' } }; }
    };
    async function cargar() {
        if (cargando) { otraVez = true; return; }
        cargando = true;
        const t0 = Date.now();
        const x = await d.pedir(evento, payload);
        if (x.ok) { d.datos = x.data; d.tiempos.push(Date.now() - t0); } else d.errores.push(x.error?.codigo);
        cargando = false;
        if (otraVez) { otraVez = false; cargar(); }
    }
    // como main.js: al conectar entra a su vista y recarga; ante un aviso recarga a los 300 ms
    socket.on('connect', async () => { await d.pedir('vista:entrar', { vista }); await cargar(); alConectar?.(); });
    socket.on('documentos:actualizado', () => { clearTimeout(espera); espera = setTimeout(cargar, 300); });
    d.conectar = () => new Promise((resolver) => { alConectar = resolver; socket.connect(); });
    d.cortar = () => { d.fueCortado = true; clearTimeout(espera); socket.disconnect(); };
    d.cerrar = () => { clearTimeout(espera); socket.disconnect(); };
    return d;
}

const enZona = (datos, doc) => ['imprimir', 'impresos', 'picking'].find((l) => datos?.[l]?.some((f) => f.documento === doc)) ?? null;
const enDespacho = (datos, doc) => ['porLlegar', 'check', 'embalar'].find((l) => datos?.[l]?.some((f) => f.documento === doc)) ?? null;
const filaDe = (datos, lista, doc) => datos?.[lista]?.find((f) => f.documento === doc);
const enMaestro = (d, doc) => [...(d?.nuevos ?? []), ...(d?.estados ?? []), ...(d?.checking ?? [])].some((f) => f.documento === doc);

// navegador real: sección (título h2) y texto de la fila donde aparece el documento
const ubicar = (p, doc) => p.evaluate((doc) => [...document.querySelectorAll('main button.font-mono')]
    .filter((b) => b.textContent.trim() === doc)
    .map((b) => ({ seccion: b.closest('section')?.querySelector('h2')?.textContent.trim() ?? '', fila: b.closest('tr')?.textContent ?? '' })), doc);

/** Espera a que cada pantalla cumpla su condición; informa la mediana y el máximo. */
async function medir(titulo, t0, objetivos, limiteMs = 10000) {
    const resultados = await Promise.all(objetivos.map(async ({ quien, cumple }) => {
        while (Date.now() - t0 < limiteMs) {
            try { if (await cumple()) return { quien, ms: Date.now() - t0 }; } catch { /* página recargando */ }
            await esperar(20);
        }
        return { quien, ms: null };
    }));
    const tarde = resultados.filter((x) => x.ms === null);
    const ms = resultados.map((x) => x.ms).filter((x) => x !== null).sort((a, b) => a - b);
    ok(!tarde.length, `${titulo}: ${resultados.length} pantallas al día · mediana ${ms[Math.floor(ms.length / 2)]} ms · máx ${ms.at(-1)} ms`
        + (tarde.length ? ` · NO LLEGARON: ${tarde.map((x) => x.quien).join(', ')}` : ''));
}

(async () => {
    await u.iniciarApp();
    await u.verificarBasePruebas();
    const facturas = await u.facturasLibres(5, { desde: 'recientes' });
    const T = facturas.map((f) => f.documento);
    console.log(`Facturas temporales: ${T.join(', ')}`);
    const usuarios = await bd.consulta("select top 3 clave from tbl01_api_almacen_usuarios where len(clave) >= 4 and usuario not in ('CARLOS') order by usuario"); // no se imprimen
    const [U1c, U2c, U3c] = usuarios.map((x) => x.clave);
    const claveAdmin = await u.claveDe('CARLOS');

    const navegadores = [];
    const todos = [];
    let muestreo = null; let maxSesiones = 0;
    try {
        const zona = (z, n) => dispositivo(n, z === 'mym' ? 'zona-mym' : z, 'zona:listar', { zona: z });
        const maestro = (a, s, n) => dispositivo(n, a, 'maestro:listar', { almacen: a, salida: s });
        const desp = (a, s, n) => dispositivo(n, 'despacho', 'despacho:listar', { almacen: a, salida: s });
        const U = [1, 2, 3].map((i) => zona('desconocido', `desconocido-${i}`));
        const MP = [1, 2, 3].map((i) => maestro('principal', 'P', `principalP-${i}`));
        const DP = [1, 2, 3].map((i) => desp('principal', 'P', `despachoP-${i}`));
        const otros = [
            ...[1, 2, 3].map((i) => zona('z1', `z1-${i}`)), ...[1, 2, 3].map((i) => zona('z2', `z2-${i}`)),
            ...[1, 2].map((i) => zona('z3', `z3-${i}`)), ...[1, 2].map((i) => zona('mym', `mym-zona-${i}`)),
            ...[1, 2].map((i) => maestro('principal', 'G', `principalG-${i}`)), maestro('principal', 'L', 'principalL-1'),
            ...[1, 2].map((i) => maestro('ventanilla', 'G', `ventanilla-${i}`)), maestro('mym', 'G', 'mymG-1'),
            ...[1, 2].map((i) => desp('principal', 'L', `despachoL-${i}`)), desp('mym', 'L', 'despachoMymL-1'),
            ...[1, 2].map((i) => desp('mym', 'P', `despachoMymP-${i}`)),
            ...Array.from({ length: EXTRA }, (_, i) => [zona('desconocido', `extra-desc-${i}`), maestro('principal', 'P', `extra-mp-${i}`), desp('principal', 'P', `extra-dp-${i}`)][i % 3]),
        ];
        todos.push(...U, ...MP, ...DP, ...otros);
        const t0c = Date.now();
        await Promise.all(todos.map((d) => d.conectar()));
        console.log(`\n== ${todos.length} equipos simulados conectados y con su lista cargada en ${Date.now() - t0c} ms`);
        const extras = (prefijo) => otros.filter((d) => d.nombre.startsWith(prefijo));
        const vistaDesc = [...U, ...extras('extra-desc')]; const vistaMP = [...MP, ...extras('extra-mp')]; const vistaDP = [...DP, ...extras('extra-dp')];

        // 4 navegadores Chrome, cada uno en su propia ventana (como 4 PCs)
        const abrirEn = async (hash) => {
            const nav = await u.abrirNavegador();
            navegadores.push(nav);
            return nav.abrir(hash);
        };
        const [B1, B2, B3, B4] = await Promise.all(['#/zona/desconocido', '#/zona/desconocido', '#/maestro/principal/P', '#/despacho/principal/P'].map(abrirEn));
        console.log('== 4 navegadores: 2 en Zona Desconocido, 1 en Principal Provincia, 1 en Despacho Principal Provincia');

        // conexiones a la BD de este proceso (el pool de la app tiene máximo 10)
        muestreo = setInterval(async () => {
            try {
                const [{ n }] = await bd.consulta('select count(*) n from sys.dm_exec_sessions where host_process_id=@pid', { pid: u.I(process.pid) });
                maxSesiones = Math.max(maxSesiones, n);
            } catch { /* */ }
        }, 500);

        const sims = (lista, cumple) => lista.map((d) => ({ quien: d.nombre, cumple: () => cumple(d.datos) }));
        const navs = (lista, doc, cumple) => lista.map(([nombre, p]) => ({ quien: nombre, cumple: async () => cumple(await ubicar(p, doc)) }));
        const enDesconocidoNav = [['Chrome desconocido-A', B1], ['Chrome desconocido-B', B2]];

        // ===== 1. Llegan 5 facturas (las programa el sistema externo: sin aviso de la app) =====
        console.log('\n1) El sistema externo programa 5 facturas nuevas (Provincia, zona Desconocido)');
        let t0 = Date.now();
        for (const f of facturas) await u.programar(f, { despacho: 4 });
        await medir('aparecen en Zona Desconocido, Principal Provincia y Despacho (detecta el vigía, ≤5 s)', t0, [
            ...sims(vistaDesc, (d) => T.every((x) => enZona(d, x) === 'imprimir')),
            ...sims(vistaMP, (d) => T.every((x) => d?.nuevos?.some((f) => f.documento === x))),
            ...sims(vistaDP, (d) => T.every((x) => enDespacho(d, x) === 'porLlegar')),
            ...navs(enDesconocidoNav, T[0], (x) => x.some((y) => y.seccion === 'Por imprimir')),
            ...navs([['Chrome principalP', B3]], T[0], (x) => x.length > 0),
            ...navs([['Chrome despachoP', B4]], T[0], (x) => x.some((y) => y.seccion === 'Por llegar')),
        ], 12000);

        // ===== 2. Tres operarios imprimen a la vez =====
        console.log('\n2) 3 operarios de Zona Desconocido imprimen al mismo tiempo (T1, T2, T3)');
        const consultasAntes = consultasApp;
        t0 = Date.now();
        const imp = await Promise.all([[U[0], T[0], U1c], [U[1], T[1], U2c], [U[2], T[2], U3c]]
            .map(([d, doc, clave]) => d.pedir('zona:imprimir', { documento: doc, zona: 'desconocido', clave })));
        ok(imp.every((x) => x.ok), `las 3 impresiones respondieron OK en ${Date.now() - t0} ms ${imp.filter((x) => !x.ok).map((x) => x.error?.mensaje).join(' | ')}`);
        await medir('los 3 pasan a "Impresos" y el estado se ve en Principal y Despacho', t0, [
            ...sims(vistaDesc, (d) => T.slice(0, 3).every((x) => enZona(d, x) === 'impresos')),
            ...sims(vistaMP, (d) => T.slice(0, 3).every((x) => /IMPRESO/.test(filaDe(d, 'estados', x)?.estado ?? ''))),
            ...sims(vistaDP, (d) => T.slice(0, 3).every((x) => /IMPRESO/.test(filaDe(d, 'porLlegar', x)?.estado ?? ''))),
            ...navs(enDesconocidoNav, T[2], (x) => x.some((y) => y.seccion === 'Impresos')),
            ...navs([['Chrome principalP', B3]], T[0], (x) => x.some((y) => /Impreso/i.test(y.fila))),
            ...navs([['Chrome despachoP', B4]], T[1], (x) => x.some((y) => /Impreso/i.test(y.fila))),
        ]);
        await esperar(1500);
        const consultasPorCambio = consultasApp - consultasAntes;

        // ===== 3. El mismo documento, en el mismo instante =====
        console.log('\n3) 2 operarios imprimen el MISMO documento (T4) en el mismo instante');
        t0 = Date.now();
        const choque = await Promise.all([U[0].pedir('zona:imprimir', { documento: T[3], zona: 'desconocido', clave: U1c }),
            U[1].pedir('zona:imprimir', { documento: T[3], zona: 'desconocido', clave: U2c })]);
        ok(choque.filter((x) => x.ok).length === 1, `solo uno lo imprime; el otro recibe: "${choque.find((x) => !x.ok)?.error?.mensaje}"`);
        const [{ n: filasT4 }] = await bd.consulta('select count(*) n from tbl01_api_documento_tiempos where documento=@d', { d: V(T[3]) });
        ok(filasT4 === 1, `T4 quedó registrado una sola vez en tiempos (${filasT4} fila)`);
        await medir('T4 en "Impresos" en todas las pantallas de la zona', t0, sims(vistaDesc, (d) => enZona(d, T[3]) === 'impresos'));

        // ===== 4. Picking y confirmación simultáneos =====
        console.log('\n4) Los 3 operarios inician el picking a la vez y luego lo confirman a la vez');
        t0 = Date.now();
        const pk = await Promise.all([[U[0], T[0], U1c], [U[1], T[1], U2c], [U[2], T[2], U3c]]
            .map(([d, doc, clave]) => d.pedir('zona:picking', { documento: doc, zona: 'desconocido', clave })));
        ok(pk.every((x) => x.ok), 'los 3 picking respondieron OK');
        await medir('los 3 pasan a "En picking"', t0, [
            ...sims(vistaDesc, (d) => T.slice(0, 3).every((x) => enZona(d, x) === 'picking')),
            ...navs(enDesconocidoNav, T[0], (x) => x.some((y) => y.seccion === 'En picking')),
        ]);
        t0 = Date.now();
        const cf = await Promise.all([[U[0], T[0], U1c], [U[1], T[1], U2c], [U[2], T[2], U3c]]
            .map(([d, doc, clave]) => d.pedir('zona:confirmar', { documento: doc, zona: 'desconocido', clave })));
        ok(cf.every((x) => x.ok), 'las 3 confirmaciones respondieron OK');
        await medir('Principal Provincia los ve "Listo para checking"', t0, [
            ...sims(vistaMP, (d) => T.slice(0, 3).every((x) => filaDe(d, 'checking', x)?.listo === true)),
            ...navs([['Chrome principalP', B3]], T[0], (x) => x.some((y) => /Listo para checking/i.test(y.fila))),
        ]);

        // ===== 5. Checking =====
        console.log('\n5) El operario de Principal Provincia hace el checking de T1');
        t0 = Date.now();
        const ck = await MP[0].pedir('maestro:checking', { documento: T[0], clave: U1c });
        ok(ck.ok, `checking OK ${ck.ok ? '' : ck.error?.mensaje}`);
        await medir('T1 sale de la zona y aparece en "Check de despacho"', t0, [
            ...sims(vistaDesc, (d) => enZona(d, T[0]) === null),
            ...sims(vistaDP, (d) => enDespacho(d, T[0]) === 'check'),
            ...navs(enDesconocidoNav, T[0], (x) => x.length === 0),
            ...navs([['Chrome despachoP', B4]], T[0], (x) => x.some((y) => y.seccion === 'Check de despacho')),
        ]);

        // ===== 6. Corte de red =====
        console.log('\n6) 5 equipos pierden la red; mientras tanto Despacho hace el check de T1; luego vuelven');
        const caidos = [MP[1], MP[2], DP[1], DP[2], otros[0]];
        caidos.forEach((d) => d.cortar());
        await esperar(300);
        t0 = Date.now();
        const cd = await DP[0].pedir('despacho:check', { documento: T[0], almacen: 'principal', salida: 'P', clave: U2c });
        ok(cd.ok, `check de despacho OK ${cd.ok ? '' : cd.error?.mensaje}`);
        await medir('los que siguen conectados ven T1 en "Por embalar"', t0, [
            ...sims([DP[0], ...extras('extra-dp')], (d) => enDespacho(d, T[0]) === 'embalar'),
            ...navs([['Chrome despachoP', B4]], T[0], (x) => x.some((y) => y.seccion === 'Por embalar')),
        ]);
        ok(caidos.filter((d) => d.vista === 'despacho').every((d) => enDespacho(d.datos, T[0]) === 'check'), 'los desconectados aún muestran lo anterior (esperado)');
        await esperar(3000);
        t0 = Date.now();
        await Promise.all(caidos.map((d) => d.conectar()));
        await medir('al volver la red se ponen al día solos', t0, [
            ...sims(caidos.filter((d) => d.vista === 'despacho'), (d) => enDespacho(d, T[0]) === 'embalar'),
            ...sims(caidos.filter((d) => d.vista === 'principal'), (d) => !enMaestro(d, T[0])),
        ]);

        // ===== 7. Embalar =====
        console.log('\n7) Despacho embala T1');
        t0 = Date.now();
        const em = await DP[1].pedir('despacho:embalar', { documento: T[0], almacen: 'principal', salida: 'P', clave: U2c });
        ok(em.ok, `embalado OK ${em.ok ? '' : em.error?.mensaje}`);
        await medir('T1 desaparece de Despacho en todas las pantallas', t0, [
            ...sims(vistaDP, (d) => enDespacho(d, T[0]) === null),
            ...navs([['Chrome despachoP', B4]], T[0], (x) => x.length === 0),
        ]);

        // ===== 8. Cambio hecho fuera de la app =====
        console.log('\n8) Se imprime T5 por fuera de la app (otro programa / la versión anterior)');
        t0 = Date.now();
        await bd.enTransaccion((tx) => zonasRepo.marcarImpreso(tx, T[4], 'desconocido', 'OTRO PROGRAMA'));
        await medir('T5 pasa a "Impresos" (detecta el vigía, ≤5 s)', t0, [
            ...sims(vistaDesc, (d) => enZona(d, T[4]) === 'impresos'),
            ...navs(enDesconocidoNav, T[4], (x) => x.some((y) => y.seccion === 'Impresos')),
        ], 12000);

        // ===== 9. Retiro de una factura anulada que se está trabajando =====
        console.log('\n9) Un administrador retira T2 (factura anulada) mientras está en picking');
        t0 = Date.now();
        const ret = await MP[0].pedir('documento:retirar', { documento: T[1], motivo: 'Factura anulada (prueba de carga)', confirmacion: T[1], clave: claveAdmin });
        ok(ret.ok, `retiro OK ${ret.ok ? '' : ret.error?.mensaje}`);
        await medir('T2 desaparece de todas las pantallas', t0, [
            ...sims(vistaDesc, (d) => enZona(d, T[1]) === null),
            ...sims(vistaMP, (d) => !enMaestro(d, T[1])),
            ...sims(vistaDP, (d) => enDespacho(d, T[1]) === null),
            ...navs([...enDesconocidoNav, ['Chrome principalP', B3], ['Chrome despachoP', B4]], T[1], (x) => x.length === 0),
        ]);
        const tarde = await U[1].pedir('zona:confirmar', { documento: T[1], zona: 'desconocido', clave: U2c });
        ok(tarde.error?.codigo === 'RETIRADO', `el operario que la tenía ya no puede trabajarla: "${tarde.error?.mensaje}"`);

        // ---------- resumen
        clearInterval(muestreo);
        const cargas = todos.map((d) => d.tiempos).flat().sort((a, b) => a - b);
        // a un equipo al que se le cortó la red a propósito se le pueden cortar consultas en curso (esperado)
        const errs = todos.flatMap((d) => d.errores.filter((e) => !(d.fueCortado && ['DESCONECTADO', 'SIN_CONEXION'].includes(e))).map((e) => `${d.nombre}:${e}`));
        const erroresNav = navegadores.flatMap((n) => n.errores);
        console.log('\n== Resumen');
        console.log(`   recargas de lista: ${cargas.length} · mediana ${cargas[Math.floor(cargas.length / 2)]} ms · p95 ${cargas[Math.floor(cargas.length * 0.95)]} ms · máx ${cargas.at(-1)} ms`);
        console.log(`   consultas del servidor a la BD por cada acción (con ${todos.length + 4} pantallas abiertas): ~${consultasPorCambio}`);
        console.log(`   conexiones simultáneas a la BD: máximo ${maxSesiones} (el pool limita a 10, sin importar cuántos equipos)`);
        ok(errs.length === 0, `sin errores en los equipos ${errs.length ? errs.slice(0, 10).join(', ') : ''}`);
        ok(erroresNav.length === 0, `sin errores en los navegadores ${erroresNav.length ? JSON.stringify(erroresNav.slice(0, 5)) : ''}`);
    } finally {
        clearInterval(muestreo);
        todos.forEach((d) => d.cerrar());
        await Promise.all(navegadores.map((n) => n.cerrar().catch(() => {})));
        ok(await u.quitarDeApp(T) === 0, `limpieza: las ${T.length} facturas temporales se quitaron de las tablas de la app`);
    }
    terminar();
})().catch((e) => { console.error('ERROR', e); process.exit(1); });
