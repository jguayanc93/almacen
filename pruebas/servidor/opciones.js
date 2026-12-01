// Opciones: buscar documento, modificar despacho, retirar, rutas de clientes y usuarios (servicios y por socket).
// Datos temporales que se limpian al final: 2 facturas programadas, 1 dirección de rutas que se restaura
// y usuarios "prueba.v2"/"prueba.v3" que se eliminan.
const fs = require('node:fs');
const u = require('../util');
const { r, assert, V, I } = u;
const { consulta } = r('src/db/ejecutar');
const admin = r('src/servicios/administracion.service');
const seguimiento = r('src/servicios/seguimiento.service');
const rutasCli = r('src/servicios/rutasClientes.service');
const usuarios = r('src/servicios/usuarios.service');
const zonas = r('src/servicios/zonas.service');
const maestro = r('src/servicios/maestro.service');
const despacho = r('src/servicios/despacho.service');
const checking = r('src/servicios/checking.service');
const { olvidarTodasLasListas } = r('src/sockets/v2/avisos');
const { requiereAdmin } = r('src/sockets/v2/middlewares/auth');
const { resolverRuta } = r('src/servicios/rutas');

const { prueba, rechaza, terminar } = u.crearResultados();

(async () => {
    await u.iniciarApp();
    await u.verificarBasePruebas();
    try { fs.unlinkSync(process.env.REGISTRO_ADMINISTRACION); } catch { /* no existía */ }

    const facturas = await u.facturasLibres(2, { desde: 'antiguas' });
    const [T1, T2] = facturas.map((f) => f.documento);
    console.log(`   facturas temporales: ${T1} (Principal Provincia) y ${T2} (M&M Local)`);
    // claves: no se imprimen. La "ajena" es la de otro trabajador con 6+ caracteres (para probar repetidas)
    const claveAdmin = await u.claveDe('CARLOS');
    const [{ clave: claveAjena }] = await consulta("select top 1 clave from tbl01_api_almacen_usuarios where len(clave) >= 6 and usuario not in ('CARLOS','jc','jsantos','LUIS') order by usuario");
    const ruta = (await consulta("select codcli, dirid, zona, referencia from tbl01_api_almacen_rutas where codcli='C02531' and dirid=1442"))[0];
    const ws = u.cliente();
    try {
        await u.programar(facturas[0], { almacen: '01', despacho: 4 });
        await u.programar(facturas[1], { almacen: '08', despacho: 3 });
        olvidarTodasLasListas();

        console.log('== permisos');
        await prueba('administrador (sin distinguir mayúsculas)', () => requiereAdmin({ usuario: 'carlos' }));
        await prueba('operario -> SOLO_ADMINISTRADORES', () => rechaza(requiereAdmin({ usuario: 'AGUEVARA' }), 'SOLO_ADMINISTRADORES'));
        await prueba('sin usuario -> CLAVE_REQUERIDA', () => rechaza(requiereAdmin({ usuario: null }), 'CLAVE_REQUERIDA'));

        console.log('== buscar documento / seguimiento');
        await prueba('buscar por número', async () => {
            const x = await seguimiento.buscar(T1.slice(5));
            assert.ok(x.resultados.some((d) => d.documento === T1));
            return `${x.resultados.length} resultado(s)`;
        });
        await prueba('buscar muy corto -> BUSQUEDA_CORTA', () => rechaza(seguimiento.buscar('F0'), 'BUSQUEDA_CORTA'));
        await prueba('buscar con comodines no rompe', async () => { await seguimiento.buscar('%_[x'); });
        await prueba('seguimiento: pasos y permisos', async () => {
            const s = await seguimiento.seguimientoDocumento(T1);
            assert.deepEqual(s.pasos.map((p) => p.id), ['programado', 'impreso', 'picking', 'checking', 'despacho', 'embalado']);
            assert.equal(s.pasos[0].hecho, true); assert.equal(s.pasos[1].hecho, false);
            assert.equal(s.salida, 'P'); assert.deepEqual(s.puede, { cambiarSalida: true, retirar: true });
            assert.equal(s.retirado, false);
            return `${s.items.length} artículos, guía ${s.guia?.guia ?? 'sin guía'}`;
        });
        await prueba('seguimiento de documento inexistente -> NO_ENCONTRADO', () => rechaza(seguimiento.seguimientoDocumento('F009-0000001'), 'NO_ENCONTRADO'));

        console.log('== modificar despacho');
        await prueba('salida no válida', () => rechaza(admin.cambiarSalida({ documento: T1, salida: 'X', motivo: 'motivo largo', usuario: 'CARLOS' }), 'SALIDA_INVALIDA'));
        await prueba('sin motivo', () => rechaza(admin.cambiarSalida({ documento: T1, salida: 'L', motivo: ' ab ', usuario: 'CARLOS' }), 'MOTIVO_REQUERIDO'));
        await prueba('misma salida', () => rechaza(admin.cambiarSalida({ documento: T1, salida: 'P', motivo: 'motivo largo', usuario: 'CARLOS' }), 'MISMA_SALIDA'));
        await prueba('Provincia -> Local: cambia de pantalla de Despacho', async () => {
            const x = await admin.cambiarSalida({ documento: T1, salida: 'l', motivo: 'Vendedor la envió mal', usuario: 'CARLOS' });
            assert.deepEqual([x.de, x.a], ['P', 'L']);
            olvidarTodasLasListas();
            const [p, l] = await Promise.all([despacho.listarDespacho('principal', 'P'), despacho.listarDespacho('principal', 'L')]);
            assert.ok(!p.porLlegar.some((d) => d.documento === T1), 'sigue en Provincia');
            assert.ok(l.porLlegar.some((d) => d.documento === T1), 'no aparece en Local');
            const [{ despacho: d }] = await consulta('select despacho from tbl01_api_programar where documento=@d', { d: V(T1) });
            assert.equal(d, 3);
        });
        await prueba('Local -> Ventanilla -> Provincia', async () => {
            await admin.cambiarSalida({ documento: T1, salida: 'V', motivo: 'Cliente recoge en tienda', usuario: 'CARLOS' });
            olvidarTodasLasListas();
            assert.ok((await maestro.listarMaestro('ventanilla', 'G')).documentos.some((d) => d.documento === T1), 'no aparece en Ventanilla');
            await admin.cambiarSalida({ documento: T1, salida: 'P', motivo: 'Vuelve a Provincia', usuario: 'CARLOS' });
        });
        await prueba('documento embalado -> YA_EMBALADO', async () => {
            await consulta('update tbl01_api_despacho_embalados set embalado=1, em_usr=@u where documento=@d', { d: V(T2), u: V('PRUEBA') });
            await rechaza(admin.cambiarSalida({ documento: T2, salida: 'P', motivo: 'motivo largo', usuario: 'CARLOS' }), 'YA_EMBALADO');
            const s = await seguimiento.seguimientoDocumento(T2);
            assert.equal(s.puede.cambiarSalida, false);
            await consulta("update tbl01_api_despacho_embalados set embalado=0, em_usr='' where documento=@d", { d: V(T2) });
        });

        console.log('== retirar');
        await prueba('confirmación incorrecta', () => rechaza(admin.retirarDocumento({ documento: T1, motivo: 'Factura anulada', confirmacion: T2, usuario: 'CARLOS' }), 'CONFIRMACION_INCORRECTA'));
        await prueba('antes de retirar: aparece en zona, maestro y despacho', async () => {
            olvidarTodasLasListas();
            assert.ok((await zonas.listarZona('desconocido')).imprimir.some((d) => d.documento === T1));
            assert.ok((await maestro.listarMaestro('principal', 'P')).documentos.some((d) => d.documento === T1));
            assert.ok((await despacho.listarDespacho('principal', 'P')).porLlegar.some((d) => d.documento === T1));
        });
        await prueba('retirar', async () => {
            const x = await admin.retirarDocumento({ documento: T1, motivo: '  Factura   anulada por el cliente ', confirmacion: T1.toLowerCase(), usuario: 'CARLOS' });
            assert.equal(x.motivo, 'Factura anulada por el cliente');
            const [e] = await consulta('select e.estado, m.retirar from tbl01_api_documento_estado e join tbl01_api_despacho_embalados m on m.documento=e.documento where e.documento=@d', { d: V(T1) });
            assert.deepEqual([e.estado, e.retirar], ['RETIRADO', 1]);
            return `estado anterior: ${x.estadoAnterior}`;
        });
        await prueba('retirado: desaparece de zona, maestros (G y P) y despacho', async () => {
            olvidarTodasLasListas();
            const z = await zonas.listarZona('desconocido');
            assert.ok(![...z.imprimir, ...z.impresos, ...z.picking].some((d) => d.documento === T1), 'zona');
            for (const s of ['G', 'P']) {
                const m = await maestro.listarMaestro('principal', s);
                assert.ok(!m.documentos.some((d) => d.documento === T1), `maestro ${s}`);
            }
            const d = await despacho.listarDespacho('principal', 'P');
            assert.ok(![...d.porLlegar, ...d.check, ...d.embalar].some((f) => f.documento === T1), 'despacho');
        });
        await prueba('retirado: ninguna acción lo trabaja (RETIRADO)', async () => {
            await rechaza(zonas.imprimir({ documento: T1, zona: 'desconocido', usuario: 'X' }), 'RETIRADO');
            await rechaza(zonas.iniciarPicking({ documento: T1, zona: 'desconocido', usuario: 'X' }), 'RETIRADO');
            await rechaza(checking.hacerChecking({ documento: T1, usuario: 'X' }), 'RETIRADO');
            await rechaza(despacho.checkDespacho({ documento: T1, almacen: 'principal', salida: 'P', usuario: 'X' }), 'RETIRADO');
            await rechaza(admin.cambiarSalida({ documento: T1, salida: 'L', motivo: 'motivo largo', usuario: 'CARLOS' }), 'RETIRADO');
            await rechaza(admin.retirarDocumento({ documento: T1, motivo: 'otra vez', confirmacion: T1, usuario: 'CARLOS' }), 'YA_RETIRADO');
        });
        await prueba('retirado: el seguimiento lo muestra con quién, cuándo y motivo', async () => {
            const s = await seguimiento.seguimientoDocumento(T1);
            assert.equal(s.retirado, true); assert.equal(s.estado, 'RETIRADO');
            assert.equal(s.retiro.por, 'CARLOS'); assert.equal(s.retiro.motivo, 'Factura anulada por el cliente');
            assert.deepEqual(s.puede, { cambiarSalida: false, retirar: false });
            assert.deepEqual(s.historial.map((h) => h.accion), ['cambiar-salida', 'cambiar-salida', 'cambiar-salida', 'retirar']);
            assert.ok((await seguimiento.buscar(T1)).resultados.find((d) => d.documento === T1).retirado);
        });
        await prueba('el SP de la versión actual que pisa el estado no quita la marca', async () => {
            await consulta("update tbl01_api_documento_estado set estado='IMPRESO DESCONOCIDO' where documento=@d", { d: V(T1) });
            olvidarTodasLasListas();
            assert.ok(!(await zonas.listarZona('desconocido')).imprimir.some((d) => d.documento === T1));
            assert.equal((await seguimiento.seguimientoDocumento(T1)).retirado, true);
        });

        console.log('== rutas de clientes');
        await prueba('resolverRuta indica la dirección (dirid) de la factura', () => {
            const x = resolverRuta([{ destino: 'AV. X 1', dirent: 'av. x 1', zona: '', referencia: '', dirid: 7 }]);
            assert.deepEqual(x, { asignada: false, motivo: 'La dirección está registrada, pero aún no tiene ruta asignada.', dirid: 7 });
        });
        await prueba('buscar clientes', async () => {
            const x = await rutasCli.buscarClientes('hiraoka');
            assert.equal(x.clientes[0].codcli, 'C02531');
            return `${x.clientes[0].direcciones} direcciones, ${x.clientes[0].sinRuta} sin ruta`;
        });
        await prueba('direcciones desde un documento (atajo)', async () => {
            const x = await rutasCli.direccionesDeCliente({ documento: T2 });
            assert.equal(x.factura.documento, T2); assert.ok(x.factura.ruta);
            return `${x.nombre}: ${x.direcciones.length} dirección(es); ${x.factura.ruta.asignada ? 'con ruta' : x.factura.ruta.motivo}`;
        });
        await prueba('guardar normaliza mayúsculas y espacios', async () => {
            const x = await rutasCli.guardarRutas({ codcli: 'c02531', cambios: [{ dirid: 1442, zona: ' norte ', referencia: 'san   miguel ' }], usuario: 'CARLOS' });
            assert.equal(x.guardadas, 1);
            const [f] = await consulta("select zona, referencia from tbl01_api_almacen_rutas where codcli='C02531' and dirid=1442");
            assert.deepEqual([f.zona, f.referencia], ['NORTE', 'SAN MIGUEL']);
        });
        await prueba('sin cambios reales -> 0 guardadas', async () => {
            assert.equal((await rutasCli.guardarRutas({ codcli: 'C02531', cambios: [{ dirid: 1442, zona: 'Norte', referencia: 'San Miguel' }], usuario: 'CARLOS' })).guardadas, 0);
        });
        await prueba('una dirección ajena hace fallar todo el guardado (nada a medias)', async () => {
            await rechaza(rutasCli.guardarRutas({ codcli: 'C02531', cambios: [{ dirid: 1442, zona: 'SUR', referencia: 'X' }, { dirid: 4934, zona: 'SUR', referencia: 'X' }], usuario: 'CARLOS' }), 'DIRECCION_NO_ENCONTRADA');
            const [f] = await consulta("select zona from tbl01_api_almacen_rutas where codcli='C02531' and dirid=1442");
            assert.equal(f.zona, 'NORTE');
        });
        await prueba('validaciones', async () => {
            await rechaza(rutasCli.guardarRutas({ codcli: "C0'1", cambios: [{ dirid: 1 }], usuario: 'x' }), 'CLIENTE_INVALIDO');
            await rechaza(rutasCli.guardarRutas({ codcli: 'C02531', cambios: [], usuario: 'x' }), 'SIN_CAMBIOS');
            await rechaza(rutasCli.guardarRutas({ codcli: 'C02531', cambios: [{ dirid: 1442, zona: 'x'.repeat(51), referencia: '' }], usuario: 'x' }), 'ZONA_LARGA');
        });
        await prueba('sugerencias sin variantes de espacios', async () => {
            const s = await rutasCli.valoresUsados();
            assert.ok(!s.referencias.some((v) => /\s\s/.test(v)));
            return `${s.zonas.length} zonas, ${s.referencias.length} referencias`;
        });

        console.log('== usuarios');
        const claveNueva = `PV2${Math.random().toString(36).slice(2, 8)}`;
        await prueba('registrar', async () => {
            const x = await usuarios.crear({ nombre: ' usuario   de prueba v2 ', usuario: 'prueba.v2', claveNueva, admin: 'CARLOS' });
            assert.deepEqual(x, { usuario: 'prueba.v2', nombre: 'USUARIO DE PRUEBA V2' });
            assert.ok((await usuarios.listar()).usuarios.some((u) => u.usuario === 'prueba.v2' && !u.esAdmin));
        });
        await prueba('usuario repetido (sin distinguir mayúsculas)', () => rechaza(usuarios.crear({ nombre: 'Otro', usuario: 'PRUEBA.V2', claveNueva: 'abcd1234x', admin: 'CARLOS' }), 'USUARIO_DUPLICADO'));
        await prueba('clave repetida', () => rechaza(usuarios.crear({ nombre: 'Otro', usuario: 'prueba.v3', claveNueva: claveAjena, admin: 'CARLOS' }), 'CLAVE_DUPLICADA'));
        await prueba('validaciones de datos', async () => {
            await rechaza(usuarios.crear({ nombre: 'Otro', usuario: 'con espacio', claveNueva: 'abcd1234', admin: 'CARLOS' }), 'USUARIO_INVALIDO');
            await rechaza(usuarios.crear({ nombre: 'Otro', usuario: 'prueba.v3', claveNueva: 'ab c', admin: 'CARLOS' }), 'CLAVE_NUEVA_INVALIDA');
            await rechaza(usuarios.crear({ nombre: 'Otro', usuario: 'prueba.v3', claveNueva: 'abc', admin: 'CARLOS' }), 'CLAVE_NUEVA_INVALIDA');
            await rechaza(usuarios.crear({ nombre: 'yo', usuario: 'prueba.v3', claveNueva: 'abcd1234', admin: 'CARLOS' }), 'NOMBRE_INVALIDO');
        });
        await prueba('dos altas a la vez con el mismo usuario: solo una entra', async () => {
            const res = await Promise.allSettled([
                usuarios.crear({ nombre: 'Concurrente A', usuario: 'prueba.v3', claveNueva: `${claveNueva}a`, admin: 'CARLOS' }),
                usuarios.crear({ nombre: 'Concurrente B', usuario: 'prueba.v3', claveNueva: `${claveNueva}b`, admin: 'CARLOS' }),
            ]);
            assert.equal(res.filter((x) => x.status === 'fulfilled').length, 1);
            assert.equal(res.find((x) => x.status === 'rejected').reason.codigo, 'USUARIO_DUPLICADO');
            const [{ n }] = await consulta("select count(*) n from tbl01_api_almacen_usuarios where usuario='prueba.v3'");
            assert.equal(n, 1);
            await usuarios.eliminar({ usuario: 'prueba.v3', admin: 'CARLOS' });
        });
        await prueba('modificar nombre y clave; la nueva clave identifica al usuario', async () => {
            const x = await usuarios.modificar({ usuario: 'PRUEBA.V2', nombre: 'Usuario prueba cambiado', claveNueva: `${claveNueva}z`, admin: 'CARLOS' });
            assert.deepEqual([x.usuario, x.cambioNombre, x.cambioClave], ['prueba.v2', true, true]);
            assert.equal(await r('src/repositorios/usuarios.repo').buscarUsuarioPorClave(`${claveNueva}z`), 'prueba.v2');
            assert.equal(await r('src/repositorios/usuarios.repo').buscarUsuarioPorClave(claveNueva), null);
        });
        await prueba('modificar a una clave ajena -> CLAVE_DUPLICADA', () => rechaza(usuarios.modificar({ usuario: 'prueba.v2', nombre: 'X Y Z', claveNueva: claveAjena, admin: 'CARLOS' }), 'CLAVE_DUPLICADA'));
        await prueba('modificar sin cambios -> SIN_CAMBIOS', () => rechaza(usuarios.modificar({ usuario: 'prueba.v2', nombre: 'usuario prueba cambiado', admin: 'CARLOS' }), 'SIN_CAMBIOS'));

        console.log('== por socket (permisos de verdad)');
        await ws.conectar();
        const operario = `${claveNueva}z`;
        const entrar = (pantalla, clave) => ws.pedir('opciones:entrar', { pantalla, clave });
        const codigo = async (evento, payload = {}) => (await ws.pedir(evento, payload)).error?.codigo;
        await prueba('sin entrar: ni lecturas ni acciones de administrador (ACCESO_CERRADO)', async () => {
            for (const [evento, payload] of [
                ['rutas:clientes', { texto: 'hiraoka' }], ['rutas:direcciones', { documento: T2 }], ['rutas:sugerencias', {}],
                ['usuarios:listar', {}], ['documento:cambiarSalida', { documento: T2, salida: 'P', motivo: 'xxxxxx' }],
                ['rutas:guardar', { codcli: 'C02531', cambios: [{ dirid: 1442, zona: 'X', referencia: 'X' }] }],
                ['usuarios:eliminar', { usuario: 'jc' }],
            ]) assert.equal(await codigo(evento, payload), 'ACCESO_CERRADO', evento);
        });
        await prueba('mandar la clave en la acción ya no sirve', async () => {
            assert.equal(await codigo('documento:retirar', { documento: T2, motivo: 'Factura anulada', confirmacion: T2, clave: claveAdmin }), 'ACCESO_CERRADO');
            assert.equal((await seguimiento.seguimientoDocumento(T2)).retirado, false);
        });
        await prueba('operario no puede entrar (SOLO_ADMINISTRADORES) ni queda con acceso', async () => {
            for (const p of ['modificar-despacho', 'retirar-documento', 'rutas-clientes', 'usuarios']) {
                assert.equal((await entrar(p, operario)).error?.codigo, 'SOLO_ADMINISTRADORES', p);
            }
            assert.equal(await codigo('usuarios:listar'), 'ACCESO_CERRADO');
        });
        await prueba('clave inválida o pantalla no válida', async () => {
            assert.equal((await entrar('usuarios', 'no-existe-123')).error?.codigo, 'CLAVE_INVALIDA');
            assert.equal((await entrar('buscar-documento', claveAdmin)).error?.codigo, 'PANTALLA_INVALIDA');
            assert.equal((await entrar('maestro', claveAdmin)).error?.codigo, 'PANTALLA_INVALIDA');
        });
        await prueba('lecturas de Buscar documento sin clave', async () => {
            assert.equal((await ws.pedir('documento:buscar', { texto: T2 })).ok, true);
            assert.equal((await ws.pedir('documento:seguimiento', { documento: T2 })).ok, true);
        });
        await prueba('administrador entra a "Modificar despacho": cambia la salida a su nombre', async () => {
            const e = await entrar('modificar-despacho', claveAdmin);
            assert.deepEqual(e, { ok: true, data: { usuario: 'CARLOS' } });
            const x = await ws.pedir('documento:cambiarSalida', { documento: T2, salida: 'P', motivo: 'Prueba por socket' });
            assert.equal(x.ok, true, JSON.stringify(x));
            assert.deepEqual(x.data, { documento: T2, de: 'L', a: 'P' });
            assert.equal((await seguimiento.seguimientoDocumento(T2)).historial.at(-1).usuario, 'CARLOS');
        });
        await prueba('el acceso vale solo para esa pantalla', async () => {
            assert.equal(await codigo('documento:retirar', { documento: T2, motivo: 'Factura anulada', confirmacion: T2 }), 'ACCESO_CERRADO');
            assert.equal(await codigo('usuarios:listar'), 'ACCESO_CERRADO');
            assert.equal(await codigo('rutas:clientes', { texto: 'hiraoka' }), 'ACCESO_CERRADO');
        });
        await prueba('cambiar de pantalla (vista:entrar) cierra el acceso', async () => {
            await entrar('modificar-despacho', claveAdmin);
            assert.equal((await ws.pedir('vista:entrar', { vista: 'opciones' })).ok, true);
            assert.equal(await codigo('documento:cambiarSalida', { documento: T2, salida: 'L', motivo: 'xxxxxx' }), 'ACCESO_CERRADO');
        });
        await prueba('opciones:salir cierra el acceso', async () => {
            await entrar('rutas-clientes', claveAdmin);
            assert.equal((await ws.pedir('rutas:sugerencias', {})).ok, true);
            assert.equal((await ws.pedir('opciones:salir', {})).ok, true);
            assert.equal(await codigo('rutas:sugerencias'), 'ACCESO_CERRADO');
        });
        await prueba('un intento fallido cierra el acceso que había', async () => {
            await entrar('rutas-clientes', claveAdmin);
            assert.equal((await entrar('rutas-clientes', operario)).error?.codigo, 'SOLO_ADMINISTRADORES');
            assert.equal(await codigo('rutas:sugerencias'), 'ACCESO_CERRADO');
        });
        await prueba('Rutas de clientes: lecturas con acceso', async () => {
            await entrar('rutas-clientes', claveAdmin);
            assert.equal((await ws.pedir('rutas:clientes', { texto: 'hiraoka' })).ok, true);
            assert.equal((await ws.pedir('rutas:direcciones', { documento: T2 })).ok, true);
            assert.equal((await ws.pedir('rutas:sugerencias', {})).ok, true);
        });
        await prueba('Usuarios: lista sin claves; nadie puede eliminarse a sí mismo', async () => {
            await entrar('usuarios', claveAdmin);
            const lista = await ws.pedir('usuarios:listar', {});
            assert.equal(lista.ok, true); assert.ok(!JSON.stringify(lista).includes(claveAdmin), 'la lista no debe traer claves');
            assert.equal(await codigo('usuarios:eliminar', { usuario: 'carlos' }), 'ELIMINAR_PROPIO');
        });
        await prueba('administrador elimina al usuario de prueba', async () => {
            const x = await ws.pedir('usuarios:eliminar', { usuario: 'prueba.v2' });
            assert.equal(x.ok, true, JSON.stringify(x));
            assert.equal(await codigo('usuarios:eliminar', { usuario: 'prueba.v2' }), 'USUARIO_NO_ENCONTRADO');
        });
        await prueba('otra conexión no hereda el acceso', async () => {
            const otra = u.cliente();
            await otra.conectar();
            try {
                assert.equal((await otra.pedir('usuarios:listar', {})).error?.codigo, 'ACCESO_CERRADO');
            } finally {
                otra.cerrar();
            }
        });

        console.log('== registro de administración');
        await prueba('registra las acciones y nunca las claves', async () => {
            const texto = fs.readFileSync(process.env.REGISTRO_ADMINISTRACION, 'utf8');
            const entradas = texto.trim().split('\n').map((l) => JSON.parse(l));
            const acciones = entradas.map((e) => e.accion);
            for (const a of ['cambiar-salida', 'retirar', 'rutas', 'usuario-crear', 'usuario-modificar', 'usuario-eliminar']) assert.ok(acciones.includes(a), a);
            // ningún campo de clave (solo el aviso booleano cambioClave) ni ningún valor igual a una clave
            const claves = [claveNueva, `${claveNueva}z`, claveAdmin, claveAjena];
            for (const e of entradas) {
                for (const [k, v] of Object.entries(e)) {
                    assert.ok(!/clave/i.test(k) || k === 'cambioClave', `campo ${k} en el registro`);
                    assert.ok(!claves.includes(String(v)), 'el registro contiene una clave');
                }
            }
            for (const c of claves.filter((x) => String(x).length >= 6)) assert.ok(!texto.includes(c), 'el registro contiene una clave');
            return `${acciones.length} acciones registradas`;
        });
    } finally {
        ws.cerrar();
        const quedan = await u.quitarDeApp([T1, T2]);
        await consulta("delete from tbl01_api_almacen_usuarios where usuario in ('prueba.v2','prueba.v3')");
        await consulta('update tbl01_api_almacen_rutas set zona=@z, referencia=@r where codcli=@c and dirid=@i',
            { z: V(ruta.zona), r: V(ruta.referencia), c: V(ruta.codcli), i: I(ruta.dirid) });
        const [{ n: usuariosPrueba }] = await consulta("select count(*) n from tbl01_api_almacen_usuarios where usuario like 'prueba.v%'");
        const [f] = await consulta("select zona, referencia from tbl01_api_almacen_rutas where codcli='C02531' and dirid=1442");
        await prueba('limpieza: facturas quitadas, usuarios de prueba eliminados y ruta restaurada', () => {
            assert.equal(quedan, 0); assert.equal(usuariosPrueba, 0);
            assert.deepEqual([f.zona, f.referencia], [ruta.zona, ruta.referencia]);
        });
    }
    terminar();
})().catch((e) => { console.error('ERROR', e); process.exit(1); });
