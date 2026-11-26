// Maestro en Chrome: checking desde la pantalla y sincronización con otra ventana.
// 1 factura temporal de Ventanilla lista para checking; la acción se deshace (transacción sin confirmar).
const u = require('../util');
const { r, V, CAPTURAS, esperar } = u;

u.transaccionesSinConfirmar();
const { consulta } = r('src/db/ejecutar');
const { ok, terminar } = u.crearResultados();

(async () => {
    await u.iniciarApp();
    await u.verificarBasePruebas();
    const clave = await u.claveDe('CARLOS');
    const [factura] = await u.facturasLibres(1, { desde: 'antiguas' });
    const doc = factura.documento;
    const nav = await u.abrirNavegador();
    try {
        await u.programar(factura, { despacho: 1 });
        await consulta('update tbl01_api_programar set piking = 1 where documento = @d', { d: V(doc) });

        const sync = (p) => p.$eval('main [role="status"]', (n) => n.textContent.trim());
        const a = await nav.abrir('#/maestro/ventanilla/G');
        const b = await nav.abrir('#/maestro/ventanilla/G');
        ok(!(await a.$$eval('button', (bs) => bs.some((x) => x.textContent.trim() === 'Actualizar'))), 'sin botón "Actualizar": se sincroniza sola');
        ok(await a.evaluate((d) => document.querySelector('main').innerText.includes(d), doc), `la factura temporal ${doc} aparece en Ventanilla`);
        await a.screenshot({ path: `${CAPTURAS}/maestro-ventanilla.png`, fullPage: true });

        await a.bringToFront(); // Chrome pausa las pestañas de fondo
        const antesB = await sync(b);
        await esperar(1100); // para que cambie el segundo del indicador
        const pulsado = await a.evaluate((d) => {
            const fila = [...document.querySelectorAll('main tr')].find((tr) => tr.textContent.includes(d) && tr.textContent.includes('Hacer checking'));
            const boton = fila && [...fila.querySelectorAll('button')].find((x) => x.textContent.includes('Hacer checking'));
            boton?.click();
            return Boolean(boton);
        }, doc);
        ok(pulsado, 'botón "Hacer checking" en la fila de la factura');
        await u.escribirClave(a, clave);
        await a.waitForSelector('#toasts [role="status"]', { timeout: 15000 });
        ok((await a.$eval('#toasts [role="status"] p', (n) => n.textContent)).includes(doc), 'aviso de checking registrado');
        let cambio = false;
        for (let i = 0; i < 40 && !cambio; i++) { await esperar(100); cambio = (await sync(b)) !== antesB; }
        ok(cambio, `la otra ventana se actualizó sola (${await sync(b)})`);
        ok(nav.errores.length === 0, `sin errores en el navegador ${nav.errores.length ? JSON.stringify(nav.errores.slice(0, 5)) : ''}`);
    } finally {
        await nav.cerrar();
        ok(await u.quitarDeApp([doc]) === 0, 'limpieza de la factura temporal');
    }
    terminar();
})().catch((e) => { console.error('ERROR', e); process.exit(1); });
