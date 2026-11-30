// Maestro en Chrome: tabla única (avance por zona, salida, filtros, "Listos primero"), checking desde la
// pantalla y sincronización con otra ventana.
// 3 facturas temporales de Ventanilla: una lista para checking, otra con 2 zonas (una impresa) y una de M&M
// (oculta salvo que se marque "Mostrar también M&M"). El checking se deshace (transacción sin confirmar).
const u = require('../util');
const { r, V, CAPTURAS, esperar } = u;

u.transaccionesSinConfirmar();
const { consulta } = r('src/db/ejecutar');
const { ok, terminar } = u.crearResultados();

(async () => {
    await u.iniciarApp();
    await u.verificarBasePruebas();
    const clave = await u.claveDe('CARLOS');
    const facturas = await u.facturasLibres(3, { desde: 'antiguas' });
    const [doc, docZonas, docMyM] = facturas.map((f) => f.documento);
    const nav = await u.abrirNavegador();
    try {
        await u.programar(facturas[0], { despacho: 1 });
        await consulta('update tbl01_api_programar set piking = 1 where documento = @d', { d: V(doc) });
        await u.programar(facturas[1], { despacho: 1, zonas: ['Z2', 'desconocido'] });
        await consulta("update tbl01_api_almacen_documento_impreso set desconocido_imp = 1, desconocido_usr = 'PRUEBA' where documento = @d", { d: V(docZonas) });
        await u.programar(facturas[2], { despacho: 1, almacen: '08' });

        const sync = (p) => p.$eval('main [role="status"]', (n) => n.textContent.trim());
        const a = await nav.abrir('#/maestro/ventanilla/G');
        await a.evaluate(() => { localStorage.removeItem('almacen.listosPrimero'); localStorage.removeItem('almacen.ventanillaConMyM'); });
        await a.reload({ waitUntil: 'networkidle0' });
        await esperar(500);
        const b = await nav.abrir('#/maestro/ventanilla/G');
        ok(!(await a.$$eval('button', (bs) => bs.some((x) => x.textContent.trim() === 'Actualizar'))), 'sin botón "Actualizar": se sincroniza sola');

        // ---------- una sola tabla ----------
        ok(await a.$$eval('main table', (ts) => ts.length === 1), 'una sola tabla (antes: nuevos, tablero de control y checking)');
        ok(await a.$eval('main', (m) => !/tablero de control/i.test(m.textContent)), 'ya no aparece "Tablero de control"');
        ok(await a.$$eval('main thead th', (ths) => ths.map((th) => th.textContent).join('|') === 'Llegada|Documento|Cliente|Salida|Avance por zona|Acción'),
            'columnas: Llegada, Documento, Cliente, Salida, Avance por zona, Acción');

        /** Datos visibles de la fila de un documento. */
        const fila = (p, d) => p.evaluate((d) => {
            const tr = [...document.querySelectorAll('main tbody tr')].find((x) => x.textContent.includes(d));
            if (!tr) return null;
            return {
                lista: tr.classList.contains('fila-lista'),
                salida: tr.querySelector('.salida')?.textContent,
                salidaTitulo: tr.querySelector('.salida')?.title,
                zonas: [...tr.querySelectorAll('.paso-zona')].map((z) => ({ zona: z.dataset.zona, paso: z.dataset.paso, texto: z.textContent })),
                accion: tr.querySelector('td.celda-fija')?.textContent.trim(),
            };
        }, d);

        const f1 = await fila(a, doc);
        ok(f1 && f1.lista && f1.accion === 'Hacer checking', `${doc} (todas sus zonas confirmadas): fila resaltada y botón "Hacer checking"`);
        ok(f1?.salida === 'V' && f1.salidaTitulo === 'Ventanilla', 'salida abreviada "V" (Ventanilla al pasar el mouse)');
        const f2 = await fila(a, docZonas);
        ok(f2 && !f2.lista && f2.accion === 'Faltan 2 zonas', `${docZonas}: sin botón, indica "Faltan 2 zonas" (${f2?.accion})`);
        ok(f2?.zonas.length === 2
            && f2.zonas[0].zona === 'z2' && f2.zonas[0].paso === 'imprimir' && /Zona 2\s*Por imprimir/.test(f2.zonas[0].texto)
            && f2.zonas[1].zona === 'desconocido' && f2.zonas[1].paso === 'impreso' && /Desconocido\s*Impreso · PRUEBA/.test(f2.zonas[1].texto),
        `cada zona con su paso y quién lo hizo (${f2?.zonas.map((z) => z.texto).join(' / ')})`);
        await a.screenshot({ path: `${CAPTURAS}/maestro-ventanilla.png`, fullPage: true });

        // ---------- filtros con contador ----------
        const contar = (p) => p.$$eval('main .filtro-etapa', (bs) => Object.fromEntries(bs.map((x) => [x.dataset.etapa, Number(x.querySelector('.cantidad').textContent)])));
        const filasVisibles = (p) => p.$$eval('main tbody tr:not(.fila-grupo)', (trs) => trs.filter((tr) => tr.querySelector('.paso-zona, .salida')).length);
        const filtrar = async (etapa) => { await a.click(`main .filtro-etapa[data-etapa="${etapa}"]`); await esperar(100); };
        let n = await contar(a);
        ok(n.todos === n['sin-empezar'] + n['en-proceso'] + n.listo && n.todos === await filasVisibles(a), `contadores: ${JSON.stringify(n)}`);
        await filtrar('listo');
        ok(await filasVisibles(a) === n.listo && (await fila(a, doc)) && !(await fila(a, docZonas)), '"Listos para checking" muestra solo los listos');
        ok(await a.$eval('main .filtro-etapa[data-etapa="listo"]', (x) => x.getAttribute('aria-pressed') === 'true'), 'el filtro elegido queda marcado');
        await filtrar('en-proceso');
        ok(await filasVisibles(a) === n['en-proceso'] && (await fila(a, docZonas)) && !(await fila(a, doc)), '"En proceso" muestra la de zonas pendientes');
        await filtrar('sin-empezar');
        ok(await filasVisibles(a) === n['sin-empezar'] && !(await fila(a, doc)) && !(await fila(a, docZonas)), '"Sin empezar" no muestra ninguna de las dos');
        await filtrar('todos');
        await a.type('#buscar-maestro', docZonas);
        await esperar(150);
        n = await contar(a);
        ok(n.todos === 1 && n['en-proceso'] === 1 && await filasVisibles(a) === 1, 'los contadores siguen a la búsqueda');
        await a.$eval('#buscar-maestro', (x) => { x.value = ''; x.dispatchEvent(new Event('input')); });

        // ---------- Listos primero ----------
        await a.click('#listos-primero');
        await esperar(150);
        const orden = () => a.$$eval('main tbody tr', (trs) => trs.map((tr) => (tr.classList.contains('fila-grupo') ? `#${tr.textContent}` : tr.classList.contains('fila-lista') ? 'L' : 'p')));
        let o = await orden();
        const primerPendiente = o.indexOf('p');
        ok(o[0].startsWith('#Listos para checking') && primerPendiente > 0 && o.slice(1, primerPendiente - 1).every((x) => x === 'L') && !o.slice(primerPendiente).includes('L'),
            '"Listos primero": los listos arriba con su título y luego los pendientes');
        await a.screenshot({ path: `${CAPTURAS}/maestro-listos-primero.png`, fullPage: true });
        await a.reload({ waitUntil: 'networkidle0' });
        await esperar(500);
        o = await orden();
        ok(await a.$eval('#listos-primero', (x) => x.checked) && o[0].startsWith('#Listos para checking'), 'la PC recuerda "Listos primero" al recargar');
        await a.click('#listos-primero');
        await esperar(150);
        ok(!(await orden()).some((x) => x.startsWith('#')), 'sin "Listos primero": orden de llegada, sin títulos');

        // ---------- Ventanilla: las de M&M solo si se pide ----------
        const cantidadMyM = () => a.$eval('label[for="ventanilla-con-mym"] .badge-gris', (x) => Number(x.textContent));
        ok(!(await fila(a, docMyM)) && !(await a.$eval('#ventanilla-con-mym', (x) => x.checked)) && await cantidadMyM() >= 1,
            `por defecto Ventanilla no muestra las de M&M (${docMyM}); la casilla indica cuántas hay (${await cantidadMyM()})`);
        const antesMyM = (await contar(a)).todos;
        await a.click('#ventanilla-con-mym');
        await esperar(150);
        const fM = await fila(a, docMyM);
        ok(fM && fM.zonas.length === 1 && fM.zonas[0].zona === 'unica' && /Zona única/.test(fM.zonas[0].texto)
            && await a.evaluate((d) => [...document.querySelectorAll('main tbody tr')].find((x) => x.textContent.includes(d))?.querySelector('.badge-ambar')?.textContent === 'M&M', docMyM),
        '"Mostrar también M&M": aparece marcada "M&M" y con "Zona única"');
        ok((await contar(a)).todos === antesMyM + await cantidadMyM(), 'los contadores suman las de M&M');
        await a.reload({ waitUntil: 'networkidle0' });
        await esperar(500);
        ok(await a.$eval('#ventanilla-con-mym', (x) => x.checked) && (await fila(a, docMyM)), 'la PC recuerda "Mostrar también M&M" al recargar');
        await a.click('#ventanilla-con-mym');
        await esperar(150);
        ok(!(await fila(a, docMyM)), 'al desmarcarla se vuelven a ocultar');

        // ---------- Principal General: solo Local y Provincia, ruta solo en Local ----------
        const g = await nav.abrir('#/maestro/principal/G');
        const salidas = await g.$$eval('main tbody tr', (trs) => trs.map((tr) => ({ s: tr.querySelector('.salida')?.textContent, ruta: Boolean(tr.querySelector('a[href*="rutas-clientes"]') || tr.querySelector('.salida + div')) })).filter((x) => x.s));
        ok(salidas.length > 0 && salidas.every((x) => ['L', 'P'].includes(x.s)), `Principal General: salidas L y P (${[...new Set(salidas.map((x) => x.s))].join(', ')})`);
        ok(salidas.filter((x) => x.s === 'P').every((x) => !x.ruta), 'Provincia sin ruta ni transportista');
        await g.close();

        // ---------- checking ----------
        await a.bringToFront(); // Chrome pausa las pestañas de fondo
        const antesB = await sync(b);
        await esperar(1100); // para que cambie el segundo del indicador
        const pulsado = await a.evaluate((d) => {
            const tr = [...document.querySelectorAll('main tr')].find((x) => x.textContent.includes(d) && x.textContent.includes('Hacer checking'));
            const boton = tr && [...tr.querySelectorAll('button')].find((x) => x.textContent.includes('Hacer checking'));
            boton?.click();
            return Boolean(boton);
        }, doc);
        ok(pulsado, 'botón "Hacer checking" en la fila de la factura');
        await u.escribirClave(a, clave);
        await a.waitForSelector('#toasts [role="status"]', { timeout: 15000 });
        ok((await a.$eval('#toasts [role="status"] p', (x) => x.textContent)).includes(doc), 'aviso de checking registrado');
        let cambio = false;
        for (let i = 0; i < 40 && !cambio; i++) { await esperar(100); cambio = (await sync(b)) !== antesB; }
        ok(cambio, `la otra ventana se actualizó sola (${await sync(b)})`);
        ok(nav.errores.length === 0, `sin errores en el navegador ${nav.errores.length ? JSON.stringify(nav.errores.slice(0, 5)) : ''}`);
    } finally {
        await nav.cerrar();
        ok(await u.quitarDeApp([doc, docZonas, docMyM]) === 0, 'limpieza de las facturas temporales');
    }
    terminar();
})().catch((e) => { console.error('ERROR', e); process.exit(1); });
