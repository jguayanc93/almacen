// Utilidades comunes de las pruebas (ver pruebas/correr.js).
//
// - Trabajan contra la base de PRUEBAS del .env (p.ej. bdnava08) y se niegan a correr contra producción.
// - Arrancan la app en el puerto 3097 (no choca con la demo en 3001 ni con producción en 3006).
// - Los datos que necesitan los crean ellas mismas (facturas temporales programadas con el SP de la app)
//   y los quitan al terminar con jc_limpiar_documento_tablas_almacen 'retirar'.
// IMPORTANTE: requerir este archivo ANTES que cualquier módulo de src/ (fija PORT y el registro de pruebas).
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert/strict');

const raiz = path.resolve(__dirname, '..');
process.chdir(raiz);
process.env.PORT = process.env.PUERTO_PRUEBAS || '3097';
// las acciones administrativas de las pruebas no se mezclan con el registro real
process.env.REGISTRO_ADMINISTRACION = path.join(os.tmpdir(), `almacen-pruebas-${process.pid}.log`);

const { db } = require('../src/config/env');
if (db.esProduccion) {
    console.error(`Las pruebas no corren contra producción (${db.database}): crean y borran datos. Use la base de pruebas en .env.`);
    process.exit(1);
}

const r = (modulo) => require(path.join(raiz, modulo));
const URL_APP = `http://localhost:${process.env.PORT}`;
const CAPTURAS = path.join(__dirname, 'capturas');
fs.mkdirSync(CAPTURAS, { recursive: true });
const esperar = (ms) => new Promise((resolver) => setTimeout(resolver, ms));

// ---------- Resultados ----------

function crearResultados() {
    let fallos = 0;
    const res = {
        get fallos() { return fallos; },
        /** Prueba con nombre; si fn devuelve un texto se muestra al lado. */
        async prueba(nombre, fn) {
            try {
                const x = await fn();
                console.log('  ok    ', nombre, typeof x === 'string' && x ? `-> ${x}` : '');
            } catch (e) {
                fallos++;
                console.log('  FALLA ', nombre, '->', e.codigo ?? '', e.message);
            }
        },
        ok(condicion, texto) {
            if (!condicion) fallos++;
            console.log(condicion ? '  ok    ' : '  FALLA ', texto);
            return condicion;
        },
        rechaza: (promesa, codigo) => assert.rejects(promesa, (e) => { assert.equal(e.codigo, codigo, `${e.codigo}: ${e.message}`); return true; }),
        terminar() {
            console.log(fallos ? `\n${fallos} prueba(s) fallaron` : '\nTodas las pruebas pasaron');
            process.exit(fallos ? 1 : 0);
        },
    };
    return res;
}

// ---------- App y base de datos ----------

/** Confirma (por la base real conectada) que no es producción. */
async function verificarBasePruebas() {
    const [{ base }] = await r('src/db/ejecutar').consulta('select DB_NAME() as base');
    if (base === 'bdnava01') {
        console.error('Conectado a bdnava01 (producción): las pruebas se detienen.');
        process.exit(1);
    }
    return base;
}

/**
 * Las transacciones de la app se deshacen siempre al terminar (la BD no cambia).
 * Llamar ANTES de cargar servicios o la app (los servicios toman enTransaccion al cargarse).
 */
function transaccionesSinConfirmar() {
    const ejecutar = r('src/db/ejecutar');
    const { obtenerPool } = r('src/db/pool');
    ejecutar.enTransaccion = async (fn) => {
        const tx = new ejecutar.sql.Transaction(await obtenerPool());
        await tx.begin();
        try { return await fn(tx); } finally { await tx.rollback(); }
    };
}

/** Arranca la app completa en el puerto de pruebas. */
async function iniciarApp() {
    r('index.js');
    await esperar(800);
}

/** Cliente Socket.IO como el del navegador, con su propia conexión. */
function cliente() {
    const { io } = require('socket.io-client');
    const socket = io(`${URL_APP}/v2`, { transports: ['websocket'], forceNew: true, autoConnect: false, reconnection: false });
    return {
        socket,
        conectar: () => new Promise((resolver, rechazar) => {
            socket.once('connect', resolver);
            socket.once('connect_error', rechazar);
            socket.connect();
        }),
        /** Emite y espera el ack { ok, data | error }. */
        async pedir(evento, payload = {}, timeout = 15000) {
            if (!socket.connected) return { ok: false, error: { codigo: 'SIN_CONEXION' } };
            try {
                return await socket.timeout(timeout).emitWithAck(evento, payload);
            } catch {
                return { ok: false, error: { codigo: socket.connected ? 'TIMEOUT' : 'DESCONECTADO' } };
            }
        },
        cerrar: () => socket.disconnect(),
    };
}

// ---------- Datos temporales ----------

const TABLAS_APP = ['tbl01_api_programar', 'tbl01_api_almacen_documento_impreso', 'tbl01_api_almacen_documento_piking',
    'tbl01_api_almacen_documento_checking', 'tbl01_api_despacho_checking', 'tbl01_api_despacho_embalados',
    'tbl01_api_documento_estado', 'tbl01_api_documento_tiempos'];

const V = (valor) => [r('src/db/ejecutar').sql.VarChar(255), valor];
const I = (valor) => [r('src/db/ejecutar').sql.Int, valor];

/** SQL: el documento de la tabla con ese alias no está retirado (para elegir datos de prueba). */
const sinRetirados = (alias) => `not exists (select 1 from tbl01_api_despacho_embalados rx where rx.documento = ${alias}.documento and rx.retirar = 1)`;

async function existeEnApp(documento) {
    const { consulta } = r('src/db/ejecutar');
    for (const tabla of TABLAS_APP) {
        const [{ n }] = await consulta(`select count(*) n from ${tabla} where documento = @d`, { d: V(documento) });
        if (n) return true;
    }
    return false;
}

/**
 * Facturas reales del almacén 01 que NO están en las tablas de la app, con artículos.
 * `desde`: 'antiguas' | 'recientes' (para que dos pruebas no elijan las mismas).
 * `filtro`: async (datos de jc_factura_despacho_identificador) => boolean, para exigir algo más.
 */
async function facturasLibres(cantidad, { desde = 'recientes', filtro = null, excluir = [] } = {}) {
    const { sql, consulta, ejecutarSP } = r('src/db/ejecutar');
    // se descartan en la consulta las que ya están en la app (p.ej. las del día de prueba de npm run datos:prueba)
    const candidatas = await consulta(`
        select top 60 f.ndocu from mst01fac f
        where f.cdocu = '01' and f.flag = '0' and f.codalm = '01'
          and f.fecha >= dateadd(day, -365, (select max(fecha) from mst01fac where cdocu = '01'))
          and not exists (select 1 from tbl01_api_programar p where p.documento = f.ndocu)
          and not exists (select 1 from tbl01_api_documento_estado e where e.documento = f.ndocu)
          and not exists (select 1 from tbl01_api_despacho_embalados m where m.documento = f.ndocu)
        order by f.ndocu ${desde === 'antiguas' ? 'asc' : 'desc'}`);
    const elegidas = [];
    for (const { ndocu } of candidatas) {
        if (elegidas.length === cantidad) break;
        if (excluir.includes(ndocu) || await existeEnApp(ndocu)) continue;
        const [datos] = await ejecutarSP('jc_factura_despacho_identificador', { factura: [sql.VarChar(50), ndocu], entrega: [sql.VarChar(1), '4'] });
        const [{ n }] = await consulta("select count(*) n from dtl01fac where ndocu = @d and left(codi, 4) <> '0303'", { d: V(ndocu) });
        if (datos && n > 0 && (!filtro || await filtro(datos))) elegidas.push({ documento: ndocu, datos });
    }
    if (elegidas.length < cantidad) throw new Error(`No hay ${cantidad} facturas libres para la prueba`);
    return elegidas;
}

const BANDERAS = { Z1: 'zone1', Z2: 'zone2', Z3: 'zone3', desconocido: 'desconocido' };

/**
 * Programa una factura como lo hace el sistema externo (jc_programar_documento_tablas).
 * @param {{ almacen?: '01'|'08', despacho?: 1|3|4, zonas?: string[] }} opciones
 */
async function programar({ documento, datos: f }, { almacen = '01', despacho = 4, zonas = ['desconocido'] } = {}) {
    const ahora = new Date();
    const banderas = Object.fromEntries(Object.values(BANDERAS).map((b) => [b, I(0)]));
    for (const z of zonas) banderas[BANDERAS[z]] = I(1);
    await r('src/db/ejecutar').ejecutarSP('jc_programar_documento_tablas', {
        documento: V(documento), hora: V(String(ahora.getHours())), estado: I(0), cliente: V(f.nomcli), despacho: I(despacho),
        ejecutivo: V(f.codven_usu), minutos: V(String(ahora.getMinutes())), reprogramado: V('N'), piking: I(0), cheking: I(0),
        cantzone: I(zonas.length), destino: V(f.dirent), almacen: V(almacen), nom_ejecutivo: V(f.nomven), cod_cli: V(f.codcli),
        codtra: V(f.codtra), nomtra: V(f.nomtra), nomdep: V(f.nomdep), nompro: V(f.nompro), zonas: V(zonas.join(',')),
        zone1: banderas.zone1, zone2: banderas.zone2, zone3: banderas.zone3, desconocido: banderas.desconocido,
    });
}

/** Filtro para facturasLibres: el cliente tiene una sola dirección "única" en rutas (su ruta vale para toda factura). */
async function clienteConDireccionUnica(datos) {
    const filas = await r('src/db/ejecutar').consulta('select dirent from tbl01_api_almacen_rutas where codcli = @c', { c: V(datos.codcli) });
    return filas.length === 1 && String(filas[0].dirent).trim().toLowerCase() === 'unico';
}

/** Quita las facturas temporales de las 8 tablas de la app. Devuelve cuántas quedaron (debe ser 0). */
async function quitarDeApp(documentos) {
    const { sql, consulta } = r('src/db/ejecutar');
    for (const documento of documentos) {
        await consulta("exec jc_limpiar_documento_tablas_almacen @doc, 'retirar'", { doc: [sql.VarChar(12), documento] });
        await consulta('delete from tbl01_api_documento_tiempos where documento = @d', { d: V(documento) });
    }
    return (await Promise.all(documentos.map(existeEnApp))).filter(Boolean).length;
}

/** Clave de un usuario (no se imprime nunca). */
async function claveDe(usuario) {
    const [fila] = await r('src/db/ejecutar').consulta('select clave from tbl01_api_almacen_usuarios where usuario = @u', { u: V(usuario) });
    if (!fila) throw new Error(`No existe el usuario ${usuario} en la base de pruebas`);
    return fila.clave;
}

// ---------- Navegador ----------

/** Chrome sin ventana. abrir('#/zona/z2') abre una pestaña ya cargada; `errores` junta los errores de las páginas. */
async function abrirNavegador() {
    const puppeteer = require('puppeteer');
    const navegador = await puppeteer.launch({ headless: true });
    const errores = [];
    async function abrir(hash = '', ancho = 1440) {
        const p = await navegador.newPage();
        p.on('pageerror', (e) => errores.push(e.message));
        p.on('console', (m) => { if (m.type() === 'error') errores.push(m.text()); });
        await p.setViewport({ width: ancho, height: 900 });
        await p.goto(`${URL_APP}/${hash}`, { waitUntil: 'networkidle0' });
        await p.waitForFunction(() => !document.querySelector('[aria-busy="true"]'), { timeout: 15000, polling: 100 });
        await esperar(300);
        return p;
    }
    return { navegador, abrir, errores, cerrar: () => navegador.close() };
}

/** Escribe la clave en el modal de clave abierto y confirma. */
async function escribirClave(pagina, clave) {
    await pagina.waitForSelector('dialog[open] #modal-clave-campo', { timeout: 5000 });
    await pagina.type('dialog[open] #modal-clave-campo', clave);
    await pagina.click('dialog[open] button[value="ok"]');
}

module.exports = {
    raiz, r, URL_APP, CAPTURAS, esperar, assert, V, I,
    crearResultados, verificarBasePruebas, transaccionesSinConfirmar, iniciarApp, cliente,
    sinRetirados, existeEnApp, facturasLibres, clienteConDireccionUnica, programar, quitarDeApp, claveDe,
    abrirNavegador, escribirClave,
};
