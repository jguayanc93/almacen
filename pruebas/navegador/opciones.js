// Opciones en Chrome: buscar documento (libre, solo consulta), pantallas de administrador que piden la clave
// al entrar (operario rechazado; el acceso se cierra al ir a otra pantalla, al cambiar de pestaña o con
// "Salir", y lo escrito se conserva), modificar despacho (otra ventana se actualiza), retirar, rutas desde
// el atajo de Despacho Local, panel de detalle y usuarios.
// Datos temporales que se limpian: 2 facturas, el usuario "prueba.ui" y las rutas del cliente de la 2.ª factura.
const u = require('../util');
const { r, V, I, CAPTURAS, esperar } = u;
const { consulta } = r('src/db/ejecutar');
const { ok, terminar } = u.crearResultados();

(async () => {
    await u.iniciarApp();
    await u.verificarBasePruebas();
    // la 2.ª factura, de un cliente con dirección única: el atajo "Asignar ruta" siempre la encuentra
    const [segunda] = await u.facturasLibres(1, { desde: 'antiguas', filtro: u.clienteConDireccionUnica });
    const [primera] = await u.facturasLibres(1, { desde: 'antiguas', excluir: [segunda.documento] });
    const facturas = [primera, segunda];
    const [T1, T2] = facturas.map((f) => f.documento);
    const fac = Object.fromEntries(facturas.map((f) => [f.documento, f.datos]));
    const claveAdmin = await u.claveDe('CARLOS'); // no se imprime
    const claveOperario = `UI${Math.random().toString(36).slice(2, 9)}`;
    const rutasOriginales = await consulta('select dirid, zona, referencia from tbl01_api_almacen_rutas where codcli=@c', { c: V(fac[T2].codcli) });
    console.log(`   facturas temporales: ${T1} (Principal Provincia), ${T2} (Principal Local, cliente ${fac[T2].codcli})`);

    const nav = await u.abrirNavegador();
    const texto = (p) => p.evaluate(() => document.querySelector('main').innerText);
    const esperarTexto = (p, t, ms = 10000) => p.waitForFunction((t) => document.querySelector('main').innerText.toLowerCase().includes(t.toLowerCase()), { timeout: ms, polling: 100 }, t);
    const sinTexto = (p, t, ms = 10000) => p.waitForFunction((t) => !document.querySelector('main').innerText.includes(t), { timeout: ms, polling: 100 }, t);
    const pulsar = (p, t, dentro = 'body') => p.evaluate((t, dentro) => {
        const b = [...document.querySelectorAll(`${dentro} button`)].find((x) => x.textContent.trim() === t && !x.disabled);
        if (!b) return false;
        b.click();
        return true;
    }, t, dentro);
    async function clave(p, valor) {
        await p.waitForSelector('dialog[open] #modal-clave-campo', { timeout: 5000 });
        await p.type('dialog[open] #modal-clave-campo', valor);
        await p.click('dialog[open] button[value="ok"]');
    }
    // pantalla de administrador: espera el modal de entrada, entra y espera la barra "Administrador: X"
    async function entrar(p, valor = claveAdmin) {
        await clave(p, valor);
        await p.waitForFunction(() => document.querySelector('main .barra-admin')?.offsetParent, { timeout: 8000, polling: 100 });
    }
    const estadoAcceso = (p) => p.evaluate(() => ({
        cerrada: Boolean(document.querySelector('main .acceso-admin')?.offsetParent),
        abierta: Boolean(document.querySelector('main .barra-admin')?.offsetParent),
        quien: document.querySelector('main .barra-admin .font-semibold')?.textContent ?? null,
        modal: Boolean(document.querySelector('dialog[open] #modal-clave-campo')),
    }));
    // simula cambiar de pestaña del navegador y volver
    const pestana = (p, oculta) => p.evaluate((oculta) => {
        Object.defineProperty(document, 'hidden', { configurable: true, get: () => oculta });
        Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (oculta ? 'hidden' : 'visible') });
        document.dispatchEvent(new Event('visibilitychange'));
    }, oculta);
    async function ultimoToast(p) {
        await p.waitForSelector('#toasts [role]', { timeout: 10000 });
        const t = await p.$$eval('#toasts [role] p', (n) => n.at(-1).textContent);
        await p.evaluate(() => document.getElementById('toasts')?.replaceChildren());
        return t;
    }


    try {
        await u.programar(primera, { despacho: 4 });
        await u.programar(segunda, { despacho: 3 });

        // ===== Buscar documento =====
        console.log('== Buscar documento');
        const a = await nav.abrir('#/opciones/buscar-documento');
        await a.type('#buscar-documento-campo', T1.slice(5));
        await a.keyboard.press('Enter');
        await esperarTexto(a, 'Hoja de picking impresa');
        const t = await texto(a);
        ok(t.includes(T1) && t.includes('Hoja de picking impresa') && t.includes('Embalado'), 'un resultado -> abre el recorrido con todos los pasos');
        ok(!(await estadoAcceso(a)).modal && !(await a.$('main .acceso-admin')), 'Buscar documento no pide clave');
        ok(t.includes('Acciones de administrador') && t.includes('Cambiar salida →') && t.includes('Retirar documento →')
            && !(await a.$('#salida-motivo')) && !(await a.$('#retiro-motivo')), 'solo consulta: las acciones son enlaces a sus pantallas');
        const candados = await a.$$eval('#menu-lateral a', (as) => as.filter((x) => x.textContent.includes('(solo administradores)')).map((x) => x.dataset.pantalla).sort());
        ok(JSON.stringify(candados) === JSON.stringify(['modificar-despacho', 'retirar-documento', 'rutas-clientes', 'usuarios']), `menú: candado en las 4 pantallas de administrador (${candados})`);
        ok(a.url().includes(`?doc=${T1}`), 'la dirección queda con ?doc= (se puede recargar o compartir)');
        await a.screenshot({ path: `${CAPTURAS}/opciones-buscar-documento.png`, fullPage: true });
        const movil = await nav.abrir(`#/opciones/buscar-documento?doc=${T1}`, 390);
        await esperarTexto(movil, 'Hoja de picking impresa');
        await movil.screenshot({ path: `${CAPTURAS}/opciones-buscar-movil.png`, fullPage: true });
        await movil.close();

        // ===== Usuarios (se crea un operario de prueba para probar el rechazo) =====
        console.log('== Usuarios de almacén');
        const pu = await nav.abrir('#/opciones/usuarios');
        let e = await estadoAcceso(pu);
        ok(e.modal && e.cerrada && !e.abierta && !(await pu.$('main table')), 'Usuarios: al entrar pide la clave y no muestra nada antes');
        await pu.screenshot({ path: `${CAPTURAS}/opciones-acceso.png` });
        await entrar(pu);
        await esperarTexto(pu, 'Operario');
        ok((await estadoAcceso(pu)).quien === 'CARLOS', 'entra el administrador: la barra dice quién entró');
        await pulsar(pu, '+ Nuevo usuario');
        await pu.waitForSelector('dialog[open] #usuario-nombre');
        await pu.type('#usuario-nombre', 'operario de prueba ui');
        await pu.type('#usuario-usuario', 'prueba.ui');
        await pu.type('#usuario-clave', claveOperario);
        await pu.type('#usuario-clave2', claveOperario);
        await pu.screenshot({ path: `${CAPTURAS}/opciones-usuario-nuevo.png` });
        await pulsar(pu, 'Registrar', 'dialog[open]');
        ok((await ultimoToast(pu)).includes('prueba.ui registrado'), 'registrar usuario sin volver a pedir la clave');
        await esperarTexto(pu, 'OPERARIO DE PRUEBA UI');
        ok(true, 'la lista se actualiza con el nuevo usuario (nombre en mayúsculas)');
        // clave repetida -> el error se ve dentro del formulario
        await pulsar(pu, '+ Nuevo usuario');
        await pu.waitForSelector('dialog[open] #usuario-nombre');
        await pu.type('#usuario-nombre', 'otro operario');
        await pu.type('#usuario-usuario', 'prueba.ui2');
        await pu.type('#usuario-clave', claveOperario);
        await pu.type('#usuario-clave2', claveOperario);
        await pulsar(pu, 'Registrar', 'dialog[open]');
        await pu.waitForFunction(() => [...document.querySelectorAll('dialog[open] [role="alert"]')].some((x) => !x.classList.contains('hidden') && x.textContent), { timeout: 8000, polling: 100 });
        const errorForm = await pu.$eval('dialog[open] [role="alert"]:not(.hidden)', (n) => n.textContent);
        ok(errorForm.includes('ya la usa otro trabajador'), `clave repetida: el error se ve en el formulario ("${errorForm}")`);
        await pu.screenshot({ path: `${CAPTURAS}/opciones-usuario-error.png` });
        await pulsar(pu, 'Cancelar', 'dialog[open]');
        await pu.screenshot({ path: `${CAPTURAS}/opciones-usuarios.png`, fullPage: true });

        // ===== Modificar despacho (con otra ventana en Despacho Principal Local) =====
        console.log('== Modificar despacho');
        const despL = await nav.abrir('#/despacho/principal/L');
        // desde Buscar documento, el enlace "Cambiar salida →"
        const m = a;
        await m.bringToFront();
        await m.evaluate(() => [...document.querySelectorAll('main a')].find((x) => x.textContent === 'Cambiar salida →').click());
        await m.waitForSelector('dialog[open] #modal-clave-campo', { timeout: 5000 });
        ok(m.url().includes(`modificar-despacho?doc=${T1}`), 'el enlace lleva a "Modificar despacho" con el documento');
        // un operario no puede: el error se ve en el mismo modal y se puede probar otra clave
        await clave(m, claveOperario);
        await m.waitForSelector('dialog[open] #modal-clave-error', { timeout: 8000 });
        const rechazo = await m.$eval('dialog[open] #modal-clave-error', (n) => n.textContent);
        ok(rechazo.includes('Solo un administrador') && !(await estadoAcceso(m)).abierta, `operario rechazado al entrar: "${rechazo}"`);
        await m.$eval('dialog[open] #modal-clave-campo', (n) => { n.value = ''; });
        await entrar(m);
        await esperarTexto(m, 'Hoja de picking impresa');
        ok(!(await texto(m)).includes('Retirar documento'), 'en "Modificar despacho" solo se ve esa acción');
        await m.click('#salida-L');
        await m.type('#salida-motivo', 'El vendedor la envió como Provincia');
        await pulsar(m, 'Cambiar salida', 'form');
        await m.waitForSelector('dialog[open]', { timeout: 5000 });
        ok(!(await estadoAcceso(m)).modal, 'cambiar la salida no vuelve a pedir la clave (solo confirma)');
        await pulsar(m, 'Cambiar salida', 'dialog[open]');
        ok((await ultimoToast(m)).includes('ahora es de Local'), 'administrador cambia la salida a Local');
        await esperarTexto(m, 'Local · Principal');
        await esperarTexto(m, 'Cambió la salida de Provincia a Local');
        ok(true, 'el recorrido muestra la nueva salida y el historial de administración');
        await despL.bringToFront();
        await esperarTexto(despL, T1, 8000);
        ok(true, 'la otra ventana (Despacho Principal Local) muestra el documento sola');
        await m.bringToFront();
        await m.screenshot({ path: `${CAPTURAS}/opciones-modificar-despacho.png`, fullPage: true });

        // ===== Retirar =====
        console.log('== Retirar documento');
        const rt = await nav.abrir(`#/opciones/retirar-documento?doc=${T1}`);
        await entrar(rt);
        await esperarTexto(rt, 'Hoja de picking impresa');
        await rt.type('#retiro-motivo', 'Factura anulada a pedido del cliente');
        ok(await rt.$eval('button.btn-peligro', (n) => n.disabled), 'el botón espera que se escriba el número del documento');
        await rt.type('#retiro-confirmacion', T1.toLowerCase());
        ok(!(await rt.$eval('button.btn-peligro', (n) => n.disabled)), 'con el número escrito se habilita');
        await rt.screenshot({ path: `${CAPTURAS}/opciones-retirar-antes.png`, fullPage: true });
        await pulsar(rt, 'Retirar documento', 'form');
        ok((await ultimoToast(rt)).includes('fue retirado'), 'retirar sin volver a pedir la clave (a nombre de quien entró)');
        await esperarTexto(rt, 'Documento retirado por CARLOS');
        ok((await texto(rt)).includes('Motivo: Factura anulada a pedido del cliente'), 'aviso de retiro con quién y motivo');
        await rt.screenshot({ path: `${CAPTURAS}/opciones-retirado.png`, fullPage: true });
        await despL.bringToFront();
        await sinTexto(despL, T1, 8000);
        ok(true, 'desaparece solo de la otra ventana (Despacho Principal Local)');

        // ===== Rutas: atajo desde Despacho Local =====
        console.log('== Rutas de clientes');
        await esperarTexto(despL, T2, 8000);
        const fila = await despL.evaluate((doc) => {
            const fila = [...document.querySelectorAll('main tr')].find((tr) => tr.textContent.includes(doc) && tr.querySelector('a'));
            return fila ? fila.querySelector('a').getAttribute('href') : null;
        }, T2);
        ok(fila?.includes(`rutas-clientes?documento=${T2}`), `Despacho Local: "Asignar ruta" en ${T2} (${fila})`);
        await despL.screenshot({ path: `${CAPTURAS}/opciones-despacho-asignar.png`, fullPage: true });
        await despL.evaluate((doc) => {
            [...document.querySelectorAll('main tr')].find((tr) => tr.textContent.includes(doc) && tr.querySelector('a')).querySelector('a').click();
        }, T2);
        await entrar(despL);
        await esperarTexto(despL, `Factura ${T2}`);
        const marcada = await despL.$('tr.bg-amber-50 input[list="rutas-zonas"]');
        ok(Boolean(marcada), 'abre el cliente con la dirección de la factura resaltada');
        if (marcada) {
            await marcada.type('prueba  ui');
            await esperarTexto(despL, '1 dirección(es) con cambios sin guardar');
            await despL.screenshot({ path: `${CAPTURAS}/opciones-rutas.png`, fullPage: true });
            // cambiar de pestaña cierra el acceso; al volver se pide otra vez y lo escrito sigue ahí
            await pestana(despL, true);
            e = await estadoAcceso(despL);
            ok(e.cerrada && !e.abierta && !e.modal, 'al cambiar de pestaña la pantalla se cierra');
            await pestana(despL, false);
            ok(Boolean(await despL.waitForSelector('dialog[open] #modal-clave-campo', { timeout: 3000 }).catch(() => null)),
                'al volver a la pestaña pide la clave de nuevo');
            await entrar(despL);
            ok(await marcada.evaluate((n) => n.value) === 'prueba  ui', 'lo escrito (sin guardar) se conserva');
            await pulsar(despL, 'Guardar cambios');
            ok((await ultimoToast(despL)).includes('Rutas guardadas (1)'), 'guardar ruta sin volver a pedir la clave');
            const [r] = await consulta('select zona from tbl01_api_almacen_rutas where codcli=@c and dirid=@i',
                { c: V(fac[T2].codcli), i: I(await marcada.evaluate((n) => Number(n.closest('tr').querySelector('[id^="ruta-estado-"]').id.split('-').pop()))) });
            ok(r.zona === 'PRUEBA UI', `se guardó normalizada ("${r.zona}")`);
            // Despacho Local ya la agrupa
            const desp2 = await nav.abrir('#/despacho/principal/L');
            await esperarTexto(desp2, 'Ruta PRUEBA UI');
            ok(true, 'Despacho Local agrupa el documento en "Ruta PRUEBA UI"');
            await desp2.close();
        }

        // ir a otra opción vuelve a pedir la clave; cancelar deja la pantalla cerrada; "Salir" la cierra
        // (al frente: Chrome no entrega el "close" de un diálogo en una pestaña de fondo)
        await despL.bringToFront();
        await despL.evaluate(() => { location.hash = '#/opciones/usuarios'; });
        await despL.waitForSelector('dialog[open] #modal-clave-campo', { timeout: 5000 });
        ok(true, 'ir a otra opción (Usuarios) vuelve a pedir la clave');
        await pulsar(despL, 'Cancelar', 'dialog[open]');
        await esperar(200);
        e = await estadoAcceso(despL);
        ok(e.cerrada && !e.abierta && !(await despL.$('main table')), 'si cancela, la pantalla queda cerrada (sin datos)');
        await pulsar(despL, 'Ingresar');
        await entrar(despL);
        await pulsar(despL, 'Salir', 'main .barra-admin');
        await esperar(200);
        e = await estadoAcceso(despL);
        ok(e.cerrada && !e.abierta, '"Salir" cierra el acceso');

        // ===== Panel lateral -> recorrido completo =====
        console.log('== Enlace desde el panel de detalle');
        const mp = await nav.abrir('#/maestro/principal/G');
        await esperarTexto(mp, T2);
        await mp.evaluate((doc) => [...document.querySelectorAll('main button.font-mono')].find((x) => x.textContent === doc).click(), T2);
        await mp.waitForSelector('dialog.panel-lateral[open] a', { timeout: 8000 });
        await mp.evaluate(() => [...document.querySelectorAll('dialog.panel-lateral a')].find((x) => x.textContent.includes('recorrido')).click());
        await esperarTexto(mp, 'Hoja de picking impresa');
        ok(!(await mp.$('dialog.panel-lateral[open]')) && mp.url().includes(`buscar-documento?doc=${T2}`) && !(await estadoAcceso(mp)).modal,
            '"Ver recorrido completo" abre Buscar documento (sin clave) y cierra el panel');

        // ===== Usuarios: editar y eliminar =====
        console.log('== Usuarios: editar y eliminar');
        await pu.bringToFront();
        // al usar las otras pestañas, Usuarios se cerró sola (cambio de pestaña real): al volver pide la clave
        await pu.waitForSelector('dialog[open] #modal-clave-campo', { timeout: 5000 });
        e = await estadoAcceso(pu);
        ok(e.cerrada && !e.abierta, 'al volver a la pestaña de Usuarios (cambio real) estaba cerrada y pide la clave');
        await entrar(pu);
        await pu.evaluate(() => {
            const fila = [...document.querySelectorAll('main tr')].find((tr) => tr.textContent.includes('prueba.ui'));
            [...fila.querySelectorAll('button')].find((x) => x.textContent === 'Editar').click();
        });
        await pu.waitForSelector('dialog[open] #usuario-nombre');
        await pu.$eval('#usuario-nombre', (n) => { n.value = ''; });
        await pu.type('#usuario-nombre', 'operario editado ui');
        await pulsar(pu, 'Guardar', 'dialog[open]');
        ok((await ultimoToast(pu)).includes('actualizado'), 'editar nombre');
        await esperarTexto(pu, 'OPERARIO EDITADO UI');
        await pu.evaluate(() => {
            const fila = [...document.querySelectorAll('main tr')].find((tr) => tr.textContent.includes('prueba.ui'));
            [...fila.querySelectorAll('button')].find((x) => x.textContent === 'Eliminar').click();
        });
        await pu.waitForSelector('dialog[open]', { timeout: 5000 });
        ok(!(await estadoAcceso(pu)).modal, 'eliminar pide confirmación, no la clave');
        await pulsar(pu, 'Eliminar', 'dialog[open]');
        ok((await ultimoToast(pu)).includes('eliminado'), 'eliminar usuario');
        await sinTexto(pu, 'prueba.ui');
        ok(true, 'desaparece de la lista');

        ok(nav.errores.length === 0, `sin nav.errores en el navegador ${nav.errores.length ? JSON.stringify(nav.errores.slice(0, 5)) : ''}`);
    } finally {
        await nav.cerrar();
        const quedan = await u.quitarDeApp([T1, T2]);
        await consulta("delete from tbl01_api_almacen_usuarios where usuario like 'prueba.ui%'");
        for (const f of rutasOriginales) {
            await consulta('update tbl01_api_almacen_rutas set zona=@z, referencia=@r where codcli=@c and dirid=@i',
                { z: V(f.zona), r: V(f.referencia), c: V(fac[T2].codcli), i: I(f.dirid) });
        }
        const [{ n }] = await consulta("select count(*) n from tbl01_api_almacen_usuarios where usuario like 'prueba.ui%'");
        ok(quedan === 0 && n === 0, 'limpieza: facturas, usuario de prueba y rutas restaurados');
    }
    terminar();
})().catch((e) => { console.error('ERROR', e); process.exit(1); });
