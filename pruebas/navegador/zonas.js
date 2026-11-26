// Zonas en Chrome: imprimir la hoja de picking (iframe + código de barras), sincronización con otra
// ventana, hoja A4 en PDF y que los datos se muestren como texto (sin interpretar HTML).
// 2 facturas temporales (Zona 2; Desconocido ya impresa). Las acciones se deshacen.
const u = require('../util');
const { r, V, CAPTURAS, URL_APP, esperar } = u;

u.transaccionesSinConfirmar();
const ejecutar = r('src/db/ejecutar');
const { obtenerPool } = r('src/db/pool');
const zonas = r('src/servicios/zonas.service');
const zonasRepo = r('src/repositorios/zonas.repo');
const { ok, terminar } = u.crearResultados();

(async () => {
    await u.iniciarApp();
    await u.verificarBasePruebas();
    const clave = await u.claveDe('CARLOS');
    const facturas = await u.facturasLibres(2, { desde: 'antiguas' });
    const [docZ2, docImpreso] = facturas.map((f) => f.documento);
    const nav = await u.abrirNavegador();
    try {
        await u.programar(facturas[0], { zonas: ['Z2'] });
        await u.programar(facturas[1], { zonas: ['desconocido'] });
        const tx = new ejecutar.sql.Transaction(await obtenerPool()); // esta sí se confirma: la hoja ya impresa
        await tx.begin();
        await zonasRepo.marcarImpreso(tx, docImpreso, 'desconocido', 'PRUEBA');
        await tx.commit();

        const sync = (p) => p.$eval('main [role="status"]', (n) => n.textContent.trim());
        const mym = await nav.abrir('#/zona/mym');
        ok(await mym.$eval('main', (m) => m.textContent.includes('una sola hoja')), 'M&M muestra la nota de zona única');
        await mym.screenshot({ path: `${CAPTURAS}/zona-mym.png`, fullPage: true });

        const a = await nav.abrir('#/zona/z2');
        const b = await nav.abrir('#/zona/z2');
        await a.screenshot({ path: `${CAPTURAS}/zona-2.png`, fullPage: true });
        await a.bringToFront();
        const antesB = await sync(b);
        await esperar(1100);
        const pulsado = await a.evaluate((d) => {
            const fila = [...document.querySelectorAll('main tr')].find((tr) => tr.textContent.includes(d));
            const boton = fila && [...fila.querySelectorAll('button')].find((x) => x.textContent.trim() === 'Imprimir');
            boton?.click();
            return Boolean(boton);
        }, docZ2);
        ok(pulsado, `botón "Imprimir" en ${docZ2}`);
        await u.escribirClave(a, clave);
        let textoHoja = null;
        for (let i = 0; i < 50 && !textoHoja; i++) {
            textoHoja = await a.evaluate(() => document.querySelector('iframe[title="Hoja de picking"]')?.contentDocument?.body?.innerText || null);
            if (!textoHoja) await esperar(100);
        }
        ok(textoHoja?.includes(docZ2) && textoHoja.includes('Zona 2'), 'la hoja se arma para imprimir (Zona 2)');
        ok(await a.evaluate(() => Boolean(document.querySelector('iframe[title="Hoja de picking"]')?.contentDocument?.querySelector('svg rect'))), 'código de barras dibujado');
        await a.waitForSelector('#toasts [role="status"]', { timeout: 15000 });
        let cambio = false;
        for (let i = 0; i < 40 && !cambio; i++) { await esperar(100); cambio = (await sync(b)) !== antesB; }
        ok(cambio, `la otra ventana se actualizó sola (${await sync(b)})`);

        // hoja A4 con datos "peligrosos": deben verse como texto
        const { hoja } = await zonas.reimprimir({ documento: docImpreso, zona: 'desconocido' });
        hoja.observacion = `<img src=x onerror="window.__xss=1"> $& $' 100% <b>negrita</b> & "comillas"`;
        const h = await nav.navegador.newPage();
        await h.goto(`${URL_APP}/`, { waitUntil: 'networkidle0' });
        await h.evaluate(async (datos) => {
            document.head.querySelectorAll('link[rel="stylesheet"], style').forEach((n) => n.remove());
            const m = await import('/js/ui/hojaPicking.js');
            await m.escribirHoja(document, datos);
        }, hoja);
        await h.emulateMediaType('print');
        await h.setViewport({ width: 794, height: 1123 });
        await h.screenshot({ path: `${CAPTURAS}/hoja-picking.png` });
        await h.pdf({ path: `${CAPTURAS}/hoja-picking.pdf`, format: 'A4', printBackground: true });
        const texto = await h.evaluate(() => document.body.innerText);
        ok(texto.includes('<img src=x') && texto.includes("$& $'"), 'la observación se muestra como texto literal');
        ok(await h.evaluate(() => !document.querySelector('main img') && !window.__xss), 'no se creó ninguna etiqueta desde los datos');
        ok(nav.errores.length === 0, `sin errores en el navegador ${nav.errores.length ? JSON.stringify(nav.errores.slice(0, 5)) : ''}`);

        const [{ n }] = await ejecutar.consulta('select count(*) n from tbl01_api_almacen_documento_impreso where documento=@d and z2_imp=0', { d: V(docZ2) });
        ok(n === 1, 'la impresión se deshizo (transacción sin confirmar)');
    } finally {
        await nav.cerrar();
        ok(await u.quitarDeApp(facturas.map((f) => f.documento)) === 0, 'limpieza de facturas temporales');
    }
    terminar();
})().catch((e) => { console.error('ERROR', e); process.exit(1); });
