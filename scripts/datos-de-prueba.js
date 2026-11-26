// Datos de prueba: arma en la base de PRUEBAS un día con mucho movimiento, para ver la app con carga real.
//
//   npm run datos:prueba            -> programa ~160 facturas reales (o: npm run datos:prueba -- 200)
//   npm run datos:prueba -- --quitar -> quita todo lo que creó y deja las rutas como estaban
//
// Qué hace:
//  1. Toma facturas y boletas reales recientes (Principal 01 y M&M 08) que no estén en la app y las programa
//     como el sistema externo (jc_programar_documento_tablas): salida según su tipo de entrega (1 Ventanilla,
//     3 Local, 4 Provincia), su almacén y sus zonas según el mapa producto→zona.
//  2. Las avanza en el flujo con la propia app y operarios reales (imprimir, picking, confirmar, checking,
//     check de despacho, embalado): las de la mañana más avanzadas, las de la tarde recién llegadas.
//  3. Asigna ruta a parte de las direcciones de Local según el distrito, para ver Despacho Local agrupado.
// Lo creado queda en registros/datos-de-prueba.json (para quitarlo después). Se niega a usar producción.
const fs = require('node:fs');
const path = require('node:path');
const { db } = require('../src/config/env');

if (db.esProduccion) {
    console.error(`[datos] .env apunta a producción (${db.database}). Este script solo corre contra la base de pruebas.`);
    process.exit(1);
}

const { sql, consulta, ejecutarSP } = require('../src/db/ejecutar');
const { cerrarPool } = require('../src/db/pool');
const zonas = require('../src/servicios/zonas.service');
const checking = require('../src/servicios/checking.service');
const despacho = require('../src/servicios/despacho.service');
const { rutasDeDocumento } = require('../src/repositorios/documento.repo');
const { resolverRuta, normalizar } = require('../src/servicios/rutas');

const MANIFIESTO = path.join(__dirname, '..', 'registros', 'datos-de-prueba.json');
const V = (valor) => [sql.VarChar(255), valor];
const I = (valor) => [sql.Int, valor];

// números pseudoaleatorios con semilla (mismo resultado si se repite con los mismos datos)
let semilla = 20261126;
function azar() {
    semilla = (semilla + 0x6D2B79F5) | 0;
    let t = Math.imul(semilla ^ (semilla >>> 15), 1 | semilla);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const elegir = (lista) => lista[Math.floor(azar() * lista.length)];

// ---------- rutas por distrito (Lima y Callao) ----------
const RUTAS = {
    NORTE: ['COMAS', 'LOS OLIVOS', 'INDEPENDENCIA', 'SAN MARTIN DE PORRES', 'PUENTE PIEDRA', 'CARABAYLLO', 'RIMAC', 'ANCON'],
    SUR: ['SANTIAGO DE SURCO', 'SURCO', 'CHORRILLOS', 'BARRANCO', 'SAN JUAN DE MIRAFLORES', 'VILLA EL SALVADOR', 'VILLA MARIA DEL TRIUNFO', 'LURIN', 'PACHACAMAC'],
    ESTE: ['ATE', 'SAN JUAN DE LURIGANCHO', 'LA MOLINA', 'SANTA ANITA', 'EL AGUSTINO', 'LURIGANCHO', 'CHACLACAYO', 'CIENEGUILLA'],
    CENTRO: ['CERCADO DE LIMA', 'BREÑA', 'LA VICTORIA', 'LINCE', 'JESUS MARIA', 'SAN ISIDRO', 'MIRAFLORES', 'SAN BORJA', 'SURQUILLO',
        'PUEBLO LIBRE', 'MAGDALENA DEL MAR', 'MAGDALENA', 'SAN MIGUEL', 'SAN LUIS', 'LIMA'],
    CALLAO: ['CALLAO', 'BELLAVISTA', 'LA PERLA', 'LA PUNTA', 'CARMEN DE LA LEGUA', 'VENTANILLA'],
};
const DISTRITOS = Object.entries(RUTAS).flatMap(([zona, ds]) => ds.map((d) => ({ zona, distrito: normalizar(d) })));

/** Distrito de una dirección: el que aparece más al final (el distrito suele ir al último). */
function rutaPorDireccion(direccion) {
    const texto = ` ${normalizar(direccion).replace(/[^A-Z0-9]+/g, ' ')} `;
    let mejor = null;
    for (const d of DISTRITOS) {
        const pos = texto.lastIndexOf(` ${d.distrito} `);
        if (pos < 0) continue;
        const fin = pos + d.distrito.length;
        if (!mejor || fin > mejor.fin || (fin === mejor.fin && d.distrito.length > mejor.distrito.length)) mejor = { ...d, fin };
    }
    if (!mejor) return null;
    return { zona: mejor.zona, referencia: mejor.distrito === 'LIMA' ? 'CERCADO DE LIMA' : mejor.distrito };
}

// ---------- quitar ----------
async function quitar() {
    if (!fs.existsSync(MANIFIESTO)) {
        console.log('[datos] No hay datos de prueba registrados en esta PC (registros/datos-de-prueba.json).');
        return;
    }
    const m = JSON.parse(fs.readFileSync(MANIFIESTO, 'utf8'));
    for (const documento of m.documentos) {
        await consulta("exec jc_limpiar_documento_tablas_almacen @doc, 'retirar'", { doc: [sql.VarChar(12), documento] });
        await consulta('delete from tbl01_api_documento_tiempos where documento = @d', { d: V(documento) });
    }
    for (const r of m.rutas) {
        await consulta('update tbl01_api_almacen_rutas set zona = @z, referencia = @r where codcli = @c and dirid = @i',
            { z: V(r.zona), r: V(r.referencia), c: V(r.codcli), i: I(r.dirid) });
    }
    fs.unlinkSync(MANIFIESTO);
    console.log(`[datos] Quitados ${m.documentos.length} documentos y restauradas ${m.rutas.length} rutas.`);
}

// ---------- crear ----------
async function crear(cantidad) {
    const [{ base }] = await consulta('select DB_NAME() as base');
    if (base === 'bdnava01') throw new Error('Conectado a producción: se detiene.');
    const previo = fs.existsSync(MANIFIESTO) ? JSON.parse(fs.readFileSync(MANIFIESTO, 'utf8')) : { documentos: [], rutas: [] };

    const candidatas = await consulta(`
        select top (@n) f.ndocu, f.TipEnt, f.codalm
        from mst01fac f
        where f.cdocu in ('01', '03') and f.flag = '0' and f.codalm in ('01', '08') and f.TipEnt in (1, 3, 4)
          and not exists (select 1 from tbl01_api_programar p where p.documento = f.ndocu)
          and not exists (select 1 from tbl01_api_documento_estado e where e.documento = f.ndocu)
          and not exists (select 1 from tbl01_api_despacho_embalados m where m.documento = f.ndocu)
        order by f.fecha desc, f.ndocu desc`, { n: I(cantidad) });
    const operarios = (await consulta('select usuario from tbl01_api_almacen_usuarios')).map((u) => u.usuario);
    console.log(`[datos] Base ${base}: ${candidatas.length} facturas candidatas, ${operarios.length} operarios.`);

    // datos de cada factura (transportista, destino) y sus zonas según el mapa producto→zona
    const docs = [];
    for (const c of candidatas) {
        const [datos] = await ejecutarSP('jc_factura_despacho_identificador', { factura: [sql.VarChar(50), c.ndocu], entrega: [sql.VarChar(1), String(c.TipEnt)] });
        if (!datos) continue;
        const items = await consulta(`
            select distinct isnull(nullif(rtrim(z.zona), ''), 'desconocido') as zona
            from dtl01fac d left join tbl01_api_almacen_zonas z on z.codi = d.codi
            where d.ndocu = @d and left(d.codi, 4) <> '0303'`, { d: V(c.ndocu) });
        if (!items.length) continue;
        const zonasDoc = ['desconocido', 'Z1', 'Z2', 'Z3'].filter((z) => items.some((i) => i.zona === z));
        docs.push({ documento: c.ndocu, despacho: Number(c.TipEnt), almacen: c.codalm, datos, zonas: zonasDoc });
    }

    // horario del día: de 8:00 a 17:30, en orden de llegada (las primeras, más avanzadas)
    const total = docs.length;
    docs.reverse(); // la más antigua primero
    const creados = [];
    console.log(`[datos] Programando ${total} documentos…`);
    for (const [i, d] of docs.entries()) {
        const minuto = Math.round(8 * 60 + (i / Math.max(1, total - 1)) * (9.5 * 60));
        const f = d.datos;
        const b = (z) => I(d.zonas.includes(z) ? 1 : 0);
        await ejecutarSP('jc_programar_documento_tablas', {
            documento: V(d.documento), hora: V(String(Math.floor(minuto / 60))), estado: I(0), cliente: V(f.nomcli), despacho: I(d.despacho),
            ejecutivo: V(f.codven_usu), minutos: V(String(minuto % 60)), reprogramado: V('N'), piking: I(0), cheking: I(0),
            cantzone: I(d.zonas.length), destino: V(f.dirent), almacen: V(d.almacen), nom_ejecutivo: V(f.nomven), cod_cli: V(f.codcli),
            codtra: V(f.codtra), nomtra: V(f.nomtra), nomdep: V(f.nomdep), nompro: V(f.nompro), zonas: V(d.zonas.join(',')),
            zone1: b('Z1'), zone2: b('Z2'), zone3: b('Z3'), desconocido: b('desconocido'),
        });
        creados.push(d.documento);
        // se guarda a medida que avanza: si algo falla, igual se puede quitar
        fs.mkdirSync(path.dirname(MANIFIESTO), { recursive: true });
        fs.writeFileSync(MANIFIESTO, JSON.stringify({ base, creado: new Date().toISOString(), documentos: [...previo.documentos, ...creados], rutas: previo.rutas }, null, 2));
    }

    // avance en el flujo: 0 nuevo · 1 impreso · 2 en picking · 3 listo para checking · 4 checking · 5 check de despacho · 6 embalado
    console.log('[datos] Avanzando documentos en el flujo (como lo harían los operarios)…');
    const cuenta = [0, 0, 0, 0, 0, 0, 0];
    for (const [i, d] of docs.entries()) {
        const antiguedad = 1 - i / Math.max(1, total - 1); // 1 = el primero del día
        const puntaje = antiguedad * 0.85 + azar() * 0.35;
        let etapa = puntaje < 0.38 ? 0 : puntaje < 0.5 ? 1 : puntaje < 0.62 ? 2 : puntaje < 0.72 ? 3 : puntaje < 0.84 ? 4 : puntaje < 0.95 ? 5 : 6;
        if (d.despacho === 1) etapa = Math.min(etapa, 4); // Ventanilla termina en el checking
        try {
            await avanzar(d, etapa, operarios);
            cuenta[etapa]++;
        } catch (e) {
            console.warn(`[datos] ${d.documento}: quedó antes de la etapa ${etapa} (${e.message})`);
        }
    }

    // rutas: ~70% de las direcciones de Local sin ruta reciben una según su distrito
    const rutas = [];
    for (const d of docs.filter((x) => x.despacho === 3)) {
        const ruta = resolverRuta(await rutasDeDocumento(d.documento));
        if (ruta.asignada || !ruta.dirid || azar() > 0.7) continue;
        const nueva = rutaPorDireccion(d.datos.dirent);
        if (!nueva) continue;
        const [actual] = await consulta('select codcli, dirid, zona, referencia from tbl01_api_almacen_rutas where dirid = @i', { i: I(ruta.dirid) });
        if (!actual || rutas.some((r) => r.dirid === actual.dirid) || previo.rutas.some((r) => r.dirid === actual.dirid)) continue;
        rutas.push({ codcli: actual.codcli, dirid: actual.dirid, zona: actual.zona ?? '', referencia: actual.referencia ?? '' });
        await consulta('update tbl01_api_almacen_rutas set zona = @z, referencia = @r where dirid = @i', { z: V(nueva.zona), r: V(nueva.referencia), i: I(actual.dirid) });
    }
    fs.writeFileSync(MANIFIESTO, JSON.stringify({ base, creado: new Date().toISOString(), documentos: [...previo.documentos, ...creados], rutas: [...previo.rutas, ...rutas] }, null, 2));

    const porTipo = (filtro) => docs.filter(filtro).length;
    console.log(`[datos] Listo: ${creados.length} documentos programados.`);
    console.log(`        Principal: ${porTipo((d) => d.almacen === '01')} · M&M: ${porTipo((d) => d.almacen === '08')}`);
    console.log(`        Ventanilla: ${porTipo((d) => d.despacho === 1)} · Local: ${porTipo((d) => d.despacho === 3)} · Provincia: ${porTipo((d) => d.despacho === 4)}`);
    console.log(`        Con Zona 1/2/3: ${porTipo((d) => d.zonas.some((z) => z !== 'desconocido'))} · más de una zona: ${porTipo((d) => d.zonas.length > 1)}`);
    console.log(`        Etapas: nuevos ${cuenta[0]} · impresos ${cuenta[1]} · en picking ${cuenta[2]} · listos para checking ${cuenta[3]} · `
        + `checking ${cuenta[4]} · check de despacho ${cuenta[5]} · embalados ${cuenta[6]}`);
    console.log(`        Rutas asignadas a direcciones de Local: ${rutas.length}`);
}

/** Lleva un documento hasta la etapa pedida usando los mismos servicios que las pantallas. */
async function avanzar(d, etapa, operarios) {
    if (etapa === 0) return;
    const pantallas = d.almacen === '08' ? ['mym'] : d.zonas.map((z) => (z === 'desconocido' ? 'desconocido' : z.toLowerCase()));
    // en las etapas intermedias, los documentos de varias zonas quedan con unas zonas más avanzadas que otras
    const parcial = (lista) => (lista.length > 1 ? lista.filter((_, k) => k === 0 || azar() < 0.5) : lista);
    const quien = () => elegir(operarios);

    const impresas = etapa === 1 ? parcial(pantallas) : pantallas;
    for (const p of impresas) await zonas.imprimir({ documento: d.documento, zona: p, usuario: quien() });
    if (etapa === 1) return;

    const enPicking = etapa === 2 ? parcial(impresas) : impresas;
    for (const p of enPicking) await zonas.iniciarPicking({ documento: d.documento, zona: p, usuario: quien() });
    if (etapa === 2) {
        // algunas zonas ya confirmadas mientras otras siguen en picking
        if (enPicking.length > 1) await zonas.confirmarPicking({ documento: d.documento, zona: enPicking[0] });
        return;
    }
    for (const p of enPicking) await zonas.confirmarPicking({ documento: d.documento, zona: p });
    if (etapa === 3) return;

    await checking.hacerChecking({ documento: d.documento, usuario: quien() });
    if (etapa === 4 || d.despacho === 1) return;

    const pantalla = { documento: d.documento, almacen: d.almacen === '08' ? 'mym' : 'principal', salida: d.despacho === 3 ? 'L' : 'P' };
    await despacho.checkDespacho({ ...pantalla, usuario: quien() });
    if (etapa === 5) return;
    await despacho.embalar({ ...pantalla, usuario: quien() });
}

(async () => {
    try {
        if (process.argv.includes('--quitar')) await quitar();
        else await crear(Number(process.argv.find((a) => /^\d+$/.test(a)) ?? 160));
    } catch (e) {
        console.error('[datos] ERROR:', e.message);
        process.exitCode = 1;
    } finally {
        await cerrarPool();
    }
})();
