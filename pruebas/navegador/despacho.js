// Despacho en Chrome: agrupación por ruta (Local) y por transportista (Provincia), check de despacho
// desde la pantalla y sincronización con otra ventana. 2 facturas temporales; la acción se deshace.
const u = require('../util');
const { r, V, CAPTURAS, esperar } = u;

u.transaccionesSinConfirmar();
const { consulta } = r('src/db/ejecutar');
const { ok, terminar } = u.crearResultados();

(async () => {
    await u.iniciarApp();
    await u.verificarBasePruebas();
    const clave = await u.claveDe('CARLOS');
    const facturas = await u.facturasLibres(2, { desde: 'antiguas' });
    const [local, provincia] = facturas.map((f) => f.documento);
    const nav = await u.abrirNavegador();
    try {
        await u.programar(facturas[0], { despacho: 3 });
        await u.programar(facturas[1], { despacho: 4 });
        await consulta('update tbl01_api_programar set piking = 1, cheking = 1 where documento = @d', { d: V(local) });

        const grupos = (p) => p.$$eval('tr.fila-grupo', (fs) => fs.map((f) => f.textContent.trim()));
        const pp = await nav.abrir('#/despacho/principal/P');
        const transportista = facturas[1].datos.nomtra.trim();
        ok((await grupos(pp)).some((g) => g.toUpperCase().includes(transportista.toUpperCase())), `Provincia agrupada por transportista ("${transportista}")`);
        await pp.screenshot({ path: `${CAPTURAS}/despacho-provincia.png`, fullPage: true });

        const sync = (p) => p.$eval('main [role="status"]', (n) => n.textContent.trim());
        const a = await nav.abrir('#/despacho/principal/L');
        const b = await nav.abrir('#/despacho/principal/L');
        ok((await grupos(a)).length > 0, 'Local con títulos de grupo por ruta');
        await a.screenshot({ path: `${CAPTURAS}/despacho-local.png`, fullPage: true });
        await a.bringToFront();
        const antesB = await sync(b);
        await esperar(1100);
        const pulsado = await a.evaluate((d) => {
            const fila = [...document.querySelectorAll('main tr')].find((tr) => tr.textContent.includes(d) && tr.textContent.includes('Check de despacho'));
            const boton = fila && [...fila.querySelectorAll('button')].find((x) => x.textContent.trim() === 'Check de despacho');
            boton?.click();
            return Boolean(boton);
        }, local);
        ok(pulsado, `botón "Check de despacho" en ${local}`);
        await u.escribirClave(a, clave);
        await a.waitForSelector('#toasts [role]', { timeout: 15000 });
        ok((await a.$eval('#toasts p', (n) => n.textContent)).includes('registrado'), 'aviso de check de despacho registrado');
        let cambio = false;
        for (let i = 0; i < 40 && !cambio; i++) { await esperar(100); cambio = (await sync(b)) !== antesB; }
        ok(cambio, `la otra ventana se actualizó sola (${await sync(b)})`);

        const movil = await nav.abrir('#/despacho/principal/P', 390);
        await movil.screenshot({ path: `${CAPTURAS}/despacho-movil.png`, fullPage: true });
        ok(nav.errores.length === 0, `sin errores en el navegador ${nav.errores.length ? JSON.stringify(nav.errores.slice(0, 5)) : ''}`);

        const [{ checkeado }] = await consulta('select checkeado from tbl01_api_despacho_checking where documento=@d', { d: V(local) });
        ok(checkeado === 0, 'el check se deshizo (transacción sin confirmar)');
    } finally {
        await nav.cerrar();
        ok(await u.quitarDeApp([local, provincia]) === 0, 'limpieza de facturas temporales');
    }
    terminar();
})().catch((e) => { console.error('ERROR', e); process.exit(1); });
