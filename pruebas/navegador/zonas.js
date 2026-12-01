// Zonas en Chrome: imprimir la hoja de picking (iframe + código de barras), sincronización con otra
// ventana, hoja en media A4 (PDF) con hasta 25 artículos, que los datos se muestren como texto (sin interpretar
// HTML) y tablas minimizables ("+N nuevos" si llegan documentos con la tabla minimizada).
// 3 facturas temporales (Zona 2; Desconocido ya impresa; Desconocido que llega con la tabla minimizada).
// Las acciones se deshacen.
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
    const facturas = await u.facturasLibres(3, { desde: 'antiguas' });
    const [docZ2, docImpreso, docNuevo] = facturas.map((f) => f.documento);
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

        // hoja de picking: media A4, Part number en lugar de Código, sin artículos/unidades/observación en la cabecera
        const { hoja } = await zonas.reimprimir({ documento: docImpreso, zona: 'desconocido' });
        const h = await nav.navegador.newPage();
        await h.goto(`${URL_APP}/`, { waitUntil: 'networkidle0' });
        /** Escribe la hoja en la página (sin los estilos de la app) y devuelve lo que eligió el ajuste a media A4. */
        const escribir = (datos) => h.evaluate(async (d) => {
            document.head.querySelectorAll('link[rel="stylesheet"], style').forEach((n) => n.remove());
            const m = await import('/js/ui/hojaPicking.js');
            await m.escribirHoja(document, d);
            return [...document.querySelectorAll('.hoja')].map((s) => ({ ...s.dataset, filas: s.querySelectorAll('tbody tr').length }));
        }, datos);
        const MEDIA_A4_MM = 148.5;

        let medidas = await escribir(hoja);
        await h.emulateMediaType('print');
        await h.setViewport({ width: 794, height: 1123 });
        await h.screenshot({ path: `${CAPTURAS}/hoja-picking.png` });
        await h.pdf({ path: `${CAPTURAS}/hoja-picking.pdf`, format: 'A4', printBackground: true, preferCSSPageSize: true });
        await h.emulateMediaType('screen');
        let texto = await h.evaluate(() => document.body.innerText);
        ok(medidas.length === 1 && Number(medidas[0].altoMm) <= MEDIA_A4_MM, `hoja real en media A4 (${medidas[0].altoMm} mm, letra ${medidas[0].letra} pt)`);
        ok(/part number/i.test(texto) && !/\bc[óo]digo\b/i.test(texto), 'columna "Part number" en lugar de "Código"');
        ok(!/art[íi]culos|observaci[óo]n/i.test(texto) && (texto.match(/unidades/gi) ?? []).length === 1 && /total de unidades/i.test(texto),
            'cabecera sin artículos, unidades ni observación (queda el total al pie)');
        const [pn] = hoja.articulos.map((x) => x.partNumber).filter(Boolean);
        ok(!pn || texto.includes(pn), `muestra el part number del ERP (${pn ?? 'sin part number'})`);

        // peor caso: 25 artículos (máximo de una factura) con textos largos -> media A4, sin cortar
        const largo = (i) => ({ codigo: `0000-${i}`, partNumber: `PN-LARGO-${String(i).padStart(2, '0')}-ABCDEFGH`, codigoFabrica: 'FDPCMGV2850W12PWR',
            descripcion: `PSU COOLER MASTER MWE GOLD V2 FM 850W 12VHPWR A/US CABLE MPE-8501-AFAAG-3U2 ITEM ${i}`.slice(0, 80), cantidad: 10, seccion: null });
        const h25 = { ...hoja, articulos: Array.from({ length: 25 }, (_, i) => largo(i + 1)) };
        medidas = await escribir(h25);
        ok(medidas.length === 1 && medidas[0].filas === 25 && Number(medidas[0].altoMm) <= MEDIA_A4_MM && medidas[0].excede === undefined,
            `25 artículos con textos largos entran en media A4 (${medidas[0].altoMm} mm, letra ${medidas[0].letra} pt, ${medidas[0].recortada === 'true' ? 'descripción cortada' : 'sin cortar'})`);
        await h.screenshot({ path: `${CAPTURAS}/hoja-picking-25.png` });
        // por si acaso: más de 25 siguen en otra media hoja
        medidas = await escribir({ ...hoja, articulos: Array.from({ length: 30 }, (_, i) => largo(i + 1)) });
        ok(medidas.length === 2 && medidas[0].filas === 25 && medidas[1].filas === 5 && medidas.every((m) => Number(m.altoMm) <= MEDIA_A4_MM),
            'más de 25 artículos: siguen en una segunda media hoja');

        // datos "peligrosos": deben verse como texto
        const peligroso = `<img src=x onerror="window.__xss=1"> $& $' 100% <b>negrita</b> & "comillas"`;
        await escribir({ ...hoja, cliente: peligroso, articulos: [{ ...hoja.articulos[0], descripcion: peligroso, partNumber: '<b>PN</b>' }] });
        texto = await h.evaluate(() => document.body.innerText);
        ok(texto.includes('<img src=x') && texto.includes("$& $'") && texto.includes('<b>PN</b>'), 'cliente, descripción y part number se muestran como texto literal');
        ok(await h.evaluate(() => !document.querySelector('main img, main b:not(.total b)') && !window.__xss), 'no se creó ninguna etiqueta desde los datos');
        ok(nav.errores.length === 0, `sin errores en el navegador ${nav.errores.length ? JSON.stringify(nav.errores.slice(0, 5)) : ''}`);

        // tablas minimizables: el operario de Desconocido solo quiere ver "Impresos"
        const z = await nav.abrir('#/zona/desconocido');
        await z.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('almacen.plegada.')).forEach((k) => localStorage.removeItem(k)));
        await z.reload({ waitUntil: 'networkidle0' });
        await esperar(500);
        const tarjeta = (id) => z.$eval(`main [data-tarjeta="${id}"]`, (s) => ({
            abierta: s.querySelector('h2 button').getAttribute('aria-expanded') === 'true',
            tablaVisible: Boolean(s.querySelector('table')?.offsetParent),
            contador: s.querySelector('header .badge-gris, header .badge-azul')?.textContent ?? '',
            nuevos: s.querySelector('.aviso-nuevos:not(.hidden)')?.textContent ?? null,
        }));
        const ID = 'zona-desconocido.imprimir';
        ok((await tarjeta(ID)).abierta, 'las tablas empiezan abiertas');
        await z.click(`main [data-tarjeta="${ID}"] h2 button`);
        await esperar(150);
        let t = await tarjeta(ID);
        ok(!t.abierta && !t.tablaVisible && t.contador !== '', `minimizar "Por imprimir": queda la cabecera con el contador (${t.contador})`);
        ok((await tarjeta('zona-desconocido.impresos')).tablaVisible, '"Impresos" sigue a la vista');
        await z.reload({ waitUntil: 'networkidle0' });
        await esperar(500);
        ok(!(await tarjeta(ID)).abierta, 'la PC recuerda la tabla minimizada al recargar');
        ok((await (await nav.abrir('#/zona/z2')).$eval('main [data-tarjeta="zona-z2.imprimir"] h2 button', (b) => b.getAttribute('aria-expanded'))) === 'true',
            'se recuerda por pantalla: en Zona 2 sigue abierta');
        await z.bringToFront();
        await u.programar(facturas[2], { zonas: ['desconocido'] }); // llega una factura nueva (la detecta el vigía)
        for (let i = 0; i < 100 && !(t = await tarjeta(ID)).nuevos; i++) await esperar(100);
        ok(t.nuevos === '+1 nuevo', `minimizada, avisa que llegó un documento (${t.nuevos})`);
        await z.screenshot({ path: `${CAPTURAS}/zona-minimizada.png` });
        await z.click(`main [data-tarjeta="${ID}"] h2 button`);
        await esperar(150);
        t = await tarjeta(ID);
        ok(t.abierta && t.tablaVisible && t.nuevos === null && await z.evaluate((d) => document.querySelector('main [data-tarjeta="zona-desconocido.imprimir"]').textContent.includes(d), docNuevo),
            'al abrirla se ve el documento nuevo y el aviso desaparece');
        await z.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('almacen.plegada.')).forEach((k) => localStorage.removeItem(k)));
        ok(nav.errores.length === 0, `sin errores en el navegador (tablas minimizables) ${nav.errores.length ? JSON.stringify(nav.errores.slice(0, 5)) : ''}`);

        const [{ n }] = await ejecutar.consulta('select count(*) n from tbl01_api_almacen_documento_impreso where documento=@d and z2_imp=0', { d: V(docZ2) });
        ok(n === 1, 'la impresión se deshizo (transacción sin confirmar)');
    } finally {
        await nav.cerrar();
        ok(await u.quitarDeApp(facturas.map((f) => f.documento)) === 0, 'limpieza de facturas temporales');
    }
    terminar();
})().catch((e) => { console.error('ERROR', e); process.exit(1); });
