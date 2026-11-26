// Opciones en Chrome: buscar documento, modificar despacho (operario rechazado, administrador sí, otra
// ventana se actualiza), retirar, rutas desde el atajo de Despacho Local, panel de detalle y usuarios.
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
        ok(t.includes('Cambiar salida') && t.includes('Retirar documento'), 'muestra las dos acciones de administrador');
        ok(a.url().includes(`?doc=${T1}`), 'la dirección queda con ?doc= (se puede recargar o compartir)');
        await a.screenshot({ path: `${CAPTURAS}/opciones-buscar-documento.png`, fullPage: true });
        const movil = await nav.abrir(`#/opciones/buscar-documento?doc=${T1}`, 390);
        await esperarTexto(movil, 'Hoja de picking impresa');
        await movil.screenshot({ path: `${CAPTURAS}/opciones-buscar-movil.png`, fullPage: true });
        await movil.close();

        // ===== Usuarios (se crea un operario de prueba para probar el rechazo) =====
        console.log('== Usuarios de almacén');
        const pu = await nav.abrir('#/opciones/usuarios');
        await esperarTexto(pu, 'Administrador');
        await pulsar(pu, '+ Nuevo usuario');
        await pu.waitForSelector('dialog[open] #usuario-nombre');
        await pu.type('#usuario-nombre', 'operario de prueba ui');
        await pu.type('#usuario-usuario', 'prueba.ui');
        await pu.type('#usuario-clave', claveOperario);
        await pu.type('#usuario-clave2', claveOperario);
        await pu.screenshot({ path: `${CAPTURAS}/opciones-usuario-nuevo.png` });
        await pulsar(pu, 'Registrar', 'dialog[open]');
        await clave(pu, claveAdmin);
        ok((await ultimoToast(pu)).includes('prueba.ui registrado'), 'registrar usuario con clave de administrador');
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
        await clave(pu, claveAdmin);
        await pu.waitForFunction(() => [...document.querySelectorAll('dialog[open] [role="alert"]')].some((x) => !x.classList.contains('hidden') && x.textContent), { timeout: 8000, polling: 100 });
        const errorForm = await pu.$eval('dialog[open] [role="alert"]:not(.hidden)', (n) => n.textContent);
        ok(errorForm.includes('ya la usa otro trabajador'), `clave repetida: el error se ve en el formulario ("${errorForm}")`);
        await pu.screenshot({ path: `${CAPTURAS}/opciones-usuario-error.png` });
        await pulsar(pu, 'Cancelar', 'dialog[open]');
        await pu.screenshot({ path: `${CAPTURAS}/opciones-usuarios.png`, fullPage: true });

        // ===== Modificar despacho (con otra ventana en Despacho Principal Local) =====
        console.log('== Modificar despacho');
        const despL = await nav.abrir('#/despacho/principal/L');
        const m = await nav.abrir(`#/opciones/modificar-despacho?doc=${T1}`);
        await esperarTexto(m, 'Hoja de picking impresa');
        ok(!(await texto(m)).includes('Retirar documento'), 'en "Modificar despacho" solo se ve esa acción');
        // un operario no puede
        await m.click('#salida-L');
        await m.type('#salida-motivo', 'El vendedor la envió como Provincia');
        await pulsar(m, 'Cambiar salida', 'form');
        await clave(m, claveOperario);
        const rechazo = await ultimoToast(m);
        ok(rechazo.includes('Solo un administrador'), `operario rechazado: "${rechazo}"`);
        // el administrador sí (lo escrito se conserva)
        ok(await m.$eval('#salida-motivo', (n) => n.value) === 'El vendedor la envió como Provincia', 'el motivo escrito se conserva tras el rechazo');
        await pulsar(m, 'Cambiar salida', 'form');
        await clave(m, claveAdmin);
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
        await esperarTexto(rt, 'Hoja de picking impresa');
        await rt.type('#retiro-motivo', 'Factura anulada a pedido del cliente');
        ok(await rt.$eval('button.btn-peligro', (n) => n.disabled), 'el botón espera que se escriba el número del documento');
        await rt.type('#retiro-confirmacion', T1.toLowerCase());
        ok(!(await rt.$eval('button.btn-peligro', (n) => n.disabled)), 'con el número escrito se habilita');
        await rt.screenshot({ path: `${CAPTURAS}/opciones-retirar-antes.png`, fullPage: true });
        await pulsar(rt, 'Retirar documento', 'form');
        await clave(rt, claveAdmin);
        ok((await ultimoToast(rt)).includes('fue retirado'), 'retirar con clave de administrador');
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
        await esperarTexto(despL, `Factura ${T2}`);
        const marcada = await despL.$('tr.bg-amber-50 input[list="rutas-zonas"]');
        ok(Boolean(marcada), 'abre el cliente con la dirección de la factura resaltada');
        if (marcada) {
            await marcada.type('prueba  ui');
            await esperarTexto(despL, '1 dirección(es) con cambios sin guardar');
            await despL.screenshot({ path: `${CAPTURAS}/opciones-rutas.png`, fullPage: true });
            await pulsar(despL, 'Guardar cambios');
            await clave(despL, claveAdmin);
            ok((await ultimoToast(despL)).includes('Rutas guardadas (1)'), 'guardar ruta con clave de administrador');
            const [r] = await consulta('select zona from tbl01_api_almacen_rutas where codcli=@c and dirid=@i',
                { c: V(fac[T2].codcli), i: I(await marcada.evaluate((n) => Number(n.closest('tr').querySelector('[id^="ruta-estado-"]').id.split('-').pop()))) });
            ok(r.zona === 'PRUEBA UI', `se guardó normalizada ("${r.zona}")`);
            // Despacho Local ya la agrupa
            const desp2 = await nav.abrir('#/despacho/principal/L');
            await esperarTexto(desp2, 'Ruta PRUEBA UI');
            ok(true, 'Despacho Local agrupa el documento en "Ruta PRUEBA UI"');
            await desp2.close();
        }

        // ===== Panel lateral -> recorrido completo =====
        console.log('== Enlace desde el panel de detalle');
        const mp = await nav.abrir('#/maestro/principal/L');
        await esperarTexto(mp, T2);
        await mp.evaluate((doc) => [...document.querySelectorAll('main button.font-mono')].find((x) => x.textContent === doc).click(), T2);
        await mp.waitForSelector('dialog.panel-lateral[open] a', { timeout: 8000 });
        await mp.evaluate(() => [...document.querySelectorAll('dialog.panel-lateral a')].find((x) => x.textContent.includes('recorrido')).click());
        await esperarTexto(mp, 'Hoja de picking impresa');
        ok(!(await mp.$('dialog.panel-lateral[open]')) && mp.url().includes(`buscar-documento?doc=${T2}`), '"Ver recorrido completo" abre Buscar documento y cierra el panel');

        // ===== Usuarios: editar y eliminar =====
        console.log('== Usuarios: editar y eliminar');
        await pu.bringToFront();
        await pu.evaluate(() => {
            const fila = [...document.querySelectorAll('main tr')].find((tr) => tr.textContent.includes('prueba.ui'));
            [...fila.querySelectorAll('button')].find((x) => x.textContent === 'Editar').click();
        });
        await pu.waitForSelector('dialog[open] #usuario-nombre');
        await pu.$eval('#usuario-nombre', (n) => { n.value = ''; });
        await pu.type('#usuario-nombre', 'operario editado ui');
        await pulsar(pu, 'Guardar', 'dialog[open]');
        await clave(pu, claveAdmin);
        ok((await ultimoToast(pu)).includes('actualizado'), 'editar nombre');
        await esperarTexto(pu, 'OPERARIO EDITADO UI');
        await pu.evaluate(() => {
            const fila = [...document.querySelectorAll('main tr')].find((tr) => tr.textContent.includes('prueba.ui'));
            [...fila.querySelectorAll('button')].find((x) => x.textContent === 'Eliminar').click();
        });
        await clave(pu, claveAdmin);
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
