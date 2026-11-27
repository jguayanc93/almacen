// Ajustes para monitores de 18,5" a 21,5": letra según el ancho, menú plegable, vista compacta y
// columna de acción fija. No cambia datos (solo lee las pantallas y las preferencias del navegador).
const u = require('../util');
const { CAPTURAS, esperar } = u;

const { ok, terminar } = u.crearResultados();

(async () => {
    await u.iniciarApp();
    const nav = await u.abrirNavegador();
    const { navegador } = nav;

    /** Abre la pantalla en un navegador "nuevo" para esta PC: sin preferencias guardadas. */
    async function abrirSinPreferencias(hash, ancho, alto) {
        const p = await navegador.newPage();
        p.on('pageerror', (e) => nav.errores.push(e.message));
        await p.setViewport({ width: ancho, height: alto });
        await p.goto(`${u.URL_APP}/${hash}`, { waitUntil: 'networkidle0' });
        await p.evaluate(() => localStorage.clear());
        await p.reload({ waitUntil: 'networkidle0' });
        await esperar(300);
        return p;
    }
    const medir = (p) => p.evaluate(() => ({
        letra: getComputedStyle(document.documentElement).fontSize,
        plegado: document.documentElement.classList.contains('menu-plegado'),
        asomado: document.documentElement.classList.contains('menu-asomado'),
        compacta: document.documentElement.classList.contains('vista-compacta'),
        menu: Math.round(document.getElementById('menu-lateral').getBoundingClientRect().width),
        menuIzq: Math.round(document.getElementById('menu-lateral').getBoundingClientRect().left),
        contenidoIzq: Math.round(document.querySelector('main').getBoundingClientRect().left),
        hash: location.hash,
    }));
    const transicion = () => esperar(350);

    try {
        // ---------- Monitor de 18,5" (1366×768) ----------
        console.log('== 1366×768 (18,5")');
        let p = await abrirSinPreferencias('#/zona/z1', 1366, 768);
        let m = await medir(p);
        ok(m.letra === '14px', `letra 14px (${m.letra})`);
        ok(m.plegado && m.menu === 56 && m.contenidoIzq === 56, `primera vez: menú plegado en franja de íconos (${m.menu}px)`);
        ok(await p.$eval('[data-grupo="despacho"]', (b) => b.title === 'Despacho' && b.getAttribute('aria-label') === 'Despacho'),
            'plegado: el ícono muestra el nombre al pasar el mouse');
        ok(await p.$eval('[data-grupo="principal"]', (b) => b.classList.contains('contiene-activa')), 'plegado: resalta el grupo de la pantalla abierta');

        await p.click('[data-grupo="despacho"]');
        await transicion();
        m = await medir(p);
        ok(m.asomado && m.menu === 252 && m.contenidoIzq === 56, `clic en un grupo: el menú se abre encima sin mover el contenido (${m.menu}px)`);
        await p.keyboard.press('Escape');
        await transicion();
        ok(!(await medir(p)).asomado, 'Escape lo vuelve a plegar');

        await p.click('[data-grupo="despacho"]');
        await transicion();
        await p.click('[data-pantalla="despacho-1-P"]');
        await transicion();
        m = await medir(p);
        ok(m.hash === '#/despacho/principal/P' && !m.asomado && m.menu === 56, 'al elegir una pantalla navega y se vuelve a plegar');

        await p.click('[data-grupo="opciones"]');
        await transicion();
        await p.mouse.click(900, 400);
        await transicion();
        ok(!(await medir(p)).asomado, 'clic fuera del menú lo vuelve a plegar');

        await p.click('#boton-menu');
        await transicion();
        m = await medir(p);
        ok(!m.plegado && m.menu === 252 && m.contenidoIzq === 252, 'botón ☰: despliega el menú fijo');
        ok(await p.$eval('#boton-menu', (b) => b.getAttribute('aria-label') === 'Plegar menú' && b.getAttribute('aria-expanded') === 'true'), 'botón ☰ dice "Plegar menú"');
        await p.reload({ waitUntil: 'networkidle0' });
        ok(!(await medir(p)).plegado, 'la PC recuerda el menú desplegado al recargar');
        await p.click('#boton-menu');
        await transicion();
        ok((await medir(p)).plegado, 'y se vuelve a plegar con el mismo botón');

        // Vista compacta
        const antes = await p.$eval('main .tabla thead th', (th) => th.getBoundingClientRect().height);
        await p.click('#boton-compacta');
        await esperar(200);
        m = await medir(p);
        const despues = await p.$eval('main .tabla thead th', (th) => th.getBoundingClientRect().height);
        ok(m.compacta && await p.$eval('#boton-compacta', (b) => b.getAttribute('aria-pressed') === 'true'), 'vista compacta activada');
        ok(despues < antes, `filas más bajas (cabecera ${antes.toFixed(1)}px → ${despues.toFixed(1)}px)`);
        ok(await p.$eval('main .descripcion-tarjeta', (n) => getComputedStyle(n).display === 'none'), 'oculta los textos de ayuda de las tarjetas');
        ok(m.letra === '14px', 'la letra no cambia en la vista compacta');
        await p.screenshot({ path: `${CAPTURAS}/pantalla-1366-compacta.png` });
        await p.reload({ waitUntil: 'networkidle0' });
        ok((await medir(p)).compacta, 'la PC recuerda la vista compacta al recargar');
        await p.click('#boton-compacta');
        await esperar(200);
        ok(!(await medir(p)).compacta, 'y se desactiva con el mismo botón');

        // Columna de acción fija (Despacho)
        ok(await p.$$eval('main .tabla thead th.celda-fija', (ths) => ths.length === 2 && ths.every((th) => getComputedStyle(th).position === 'sticky' && th.textContent === 'Acción')),
            'Despacho: la columna "Acción" queda fija a la derecha en Check de despacho y Por embalar');
        await p.close();

        // ---------- Otros monitores ----------
        console.log('== 1600×900 (20") y 1920×1080 (21,5")');
        p = await abrirSinPreferencias('#/inicio', 1600, 900);
        m = await medir(p);
        ok(m.letra === '15px' && !m.plegado, `1600×900: letra 15px y menú desplegado la primera vez (${m.letra})`);
        await p.close();
        p = await abrirSinPreferencias('#/despacho/principal/L', 1920, 1080);
        m = await medir(p);
        ok(m.letra === '16px' && !m.plegado && m.menu === 288, `1920×1080: letra 16px y menú desplegado la primera vez (${m.letra})`);
        const desbordan = await p.$$eval('main .overflow-auto', (cs) => cs.filter((c) => c.scrollWidth > c.clientWidth + 1).length);
        ok(desbordan === 0, 'Despacho a 1920 con el menú desplegado: las tablas lado a lado entran sin desplazarse a los costados');
        await p.screenshot({ path: `${CAPTURAS}/pantalla-1920-despacho.png` });
        await p.close();

        // ---------- Pantallas retiradas: Local y Provincia de los maestros Principal y M&M ----------
        console.log('== Maestros solo con "General"');
        p = await abrirSinPreferencias('#/maestro/principal/L', 1920, 1080);
        ok((await medir(p)).hash === '#/maestro/principal/G', 'una PC que quedó en "Almacén Principal · Local" pasa a "General"');
        ok(await p.$$eval('#menu-lateral [data-pantalla]', (ns) => !ns.some((n) => /^(principal|mym)-[LP]$/.test(n.dataset.pantalla))),
            'el menú ya no tiene Local ni Provincia en Almacén Principal ni en M&M');
        ok(await p.$$eval('#menu-lateral [data-pantalla^="despacho-"]', (ns) => ns.length === 4), 'Despacho mantiene sus 4 pantallas (Local y Provincia)');
        await p.goto(`${u.URL_APP}/#/maestro/mym/P`, { waitUntil: 'networkidle0' });
        await esperar(300);
        ok((await medir(p)).hash === '#/maestro/mym/G', '"M&M · Provincia" pasa a "M&M · General"');
        await p.close();

        // ---------- Tablet: el menú sigue siendo desplegable (no le afecta el plegado guardado) ----------
        console.log('== Tablet (900px)');
        p = await abrirSinPreferencias('#/inicio', 900, 800);
        await p.evaluate(() => localStorage.setItem('almacen.menuPlegado', '1'));
        await p.reload({ waitUntil: 'networkidle0' });
        m = await medir(p);
        ok(m.letra === '16px' && m.menuIzq < 0 && m.contenidoIzq === 0, 'menú oculto y letra normal');
        await p.click('#boton-menu');
        await transicion();
        m = await medir(p);
        ok(m.menuIzq === 0 && m.menu === 288, 'botón ☰ abre el menú completo');
        await p.click('[data-grupo="despacho"]');
        await p.click('[data-pantalla="despacho-8-L"]');
        await transicion();
        m = await medir(p);
        ok(m.hash === '#/despacho/mym/L' && m.menuIzq < 0, 'al elegir una pantalla se cierra');
        await p.evaluate(() => localStorage.clear());
        await p.close();

        ok(nav.errores.length === 0, `sin errores en el navegador ${nav.errores.length ? JSON.stringify(nav.errores.slice(0, 5)) : ''}`);
    } finally {
        await nav.cerrar();
    }
    terminar();
})().catch((e) => { console.error('ERROR', e); process.exit(1); });
