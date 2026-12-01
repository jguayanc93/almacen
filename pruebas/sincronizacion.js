// Prueba de sincronización: que TODAS las PCs y ventanas vean exactamente la misma información.
//   npm run prueba:sincronizacion              -> 50 PCs simuladas + 3 Chrome (cada uno con 3 pestañas y 2 ventanas)
//   npm run prueba:sincronizacion -- 80        -> 80 PCs simuladas
//   npm run prueba:sincronizacion -- 50 1234   -> repite el mismo orden "al azar" (semilla 1234)
//
// Cómo se comprueba: al terminar cada etapa se lee la verdad directo de la base (sin cachés) para cada una de las
// 12 pantallas y se exige que CADA PC simulada tenga exactamente esos datos (todas las filas y todos los campos:
// paso de cada zona, quién lo hizo, ruta, etapa…), y que CADA ventana o pestaña de Chrome muestre esos documentos
// en las mismas secciones y en el mismo orden. Las ventanas de una misma pantalla deben mostrar filas idénticas.
// Las pestañas de atrás quedan ocultas (como en un Chrome real) y también tienen que estar al día.
//
// Etapas, con 16 facturas temporales (Principal Local y Provincia, Ventanilla y M&M) que al final se quitan:
//  0. al abrir, todas ven lo mismo
//  1. llegan las 16 (las programa el sistema externo): aparecen en todas, en orden de llegada (la más antigua arriba)
//  2. tormenta en las zonas: imprimir → picking → confirmar en todas las zonas a la vez, con choques (2 PCs hacen la
//     misma acción en el mismo instante), 8 PCs que pierden la red y vuelven, una impresión hecha fuera de la app,
//     un retiro y pantallas que cambian de vista en medio
//  3. checking simultáneo desde Ventanilla, Principal y M&M (con choques)
//  4. check de despacho simultáneo (con choques)
//  5. embalado simultáneo (con choques): las facturas salen de todas las pantallas
const u = require('./util');
const { r, V, esperar } = u;

const CANTIDAD_PCS = Math.max(12, Number(process.argv[2] ?? 50));
const SEMILLA = Number(process.argv[3] ?? (Date.now() % 100000));
const { ok, terminar } = u.crearResultados();

// ---------- azar repetible (misma semilla = mismas PCs, mismos choques, mismo orden) ----------
let estadoAzar = SEMILLA >>> 0;
function azar() {
    estadoAzar = (estadoAzar + 0x6D2B79F5) >>> 0;
    let t = estadoAzar;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const elegir = (lista) => lista[Math.floor(azar() * lista.length)];
const mezclar = (lista) => lista.map((x) => [azar(), x]).sort((a, b) => a[0] - b[0]).map(([, x]) => x);

// ---------- Las 12 pantallas (peso = cuántas PCs de cada 50 la tienen abierta) ----------
const zona = (id, titulo, peso) => ({
    id: `zona-${id}`, titulo, tipo: 'zona', vista: id === 'mym' ? 'zona-mym' : id,
    evento: 'zona:listar', payload: { zona: id }, hash: `#/zona/${id}`, peso,
});
const maestro = (almacen, titulo, peso) => ({
    id: `maestro-${almacen}`, titulo, tipo: 'maestro', vista: almacen,
    evento: 'maestro:listar', payload: { almacen, salida: 'G' }, hash: `#/maestro/${almacen}/G`, peso,
});
const despacho = (almacen, salida, titulo, peso) => ({
    id: `despacho-${almacen}-${salida}`, titulo, tipo: 'despacho', vista: 'despacho',
    evento: 'despacho:listar', payload: { almacen, salida }, hash: `#/despacho/${almacen}/${salida}`, peso,
});
const PANTALLAS = [
    zona('z1', 'Zona 1', 5), zona('z2', 'Zona 2', 5), zona('z3', 'Zona 3', 4), zona('desconocido', 'Zona Desconocido', 7),
    zona('mym', 'M&M Zona única', 4),
    maestro('ventanilla', 'Ventanilla', 4), maestro('principal', 'Principal General', 6), maestro('mym', 'M&M General', 3),
    despacho('principal', 'L', 'Despacho Principal Local', 4), despacho('principal', 'P', 'Despacho Principal Provincia', 4),
    despacho('mym', 'L', 'Despacho M&M Local', 2), despacho('mym', 'P', 'Despacho M&M Provincia', 2),
];
const pantalla = (id) => PANTALLAS.find((p) => p.id === id);

/** Cuántas PCs por pantalla para un total dado, respetando los pesos. */
function repartir(total) {
    const suma = PANTALLAS.reduce((s, p) => s + p.peso, 0);
    const cuotas = PANTALLAS.map((p) => ({ p, exacta: (p.peso * total) / suma }));
    cuotas.forEach((c) => { c.n = Math.max(1, Math.floor(c.exacta)); });
    let resto = total - cuotas.reduce((s, c) => s + c.n, 0);
    for (const c of [...cuotas].sort((a, b) => (b.exacta % 1) - (a.exacta % 1))) {
        if (resto <= 0) break;
        c.n++; resto--;
    }
    return cuotas.flatMap((c) => Array.from({ length: c.n }, () => c.p));
}

// Lo que muestra cada tipo de pantalla: lista de los datos -> título de la sección en el navegador
const SECCIONES = {
    zona: [['imprimir', 'Por imprimir'], ['impresos', 'Impresos'], ['picking', 'En picking']],
    maestro: [['documentos', 'Documentos sin checking']],
    despacho: [['porLlegar', 'Por llegar'], ['check', 'Check de despacho'], ['embalar', 'Por embalar']],
};

// `generado` es solo la hora en que se armó la lista: no es información del documento
const sinHora = ({ generado, ...resto }) => resto;

/** Qué documentos debe mostrar el navegador en cada sección, en orden. */
function esperadoEnNavegador(p, datos) {
    const secciones = {};
    for (const [lista, titulo] of SECCIONES[p.tipo]) {
        let filas = datos[lista];
        // Ventanilla, por defecto, no muestra las facturas de M&M (casilla "Mostrar también M&M")
        if (p.id === 'maestro-ventanilla') filas = filas.filter((f) => f.almacen !== 'M&M');
        secciones[titulo] = filas.map((f) => f.documento);
    }
    return secciones;
}

function coincideNavegador(vistas, esperado) {
    const titulos = Object.keys(esperado);
    if (Object.keys(vistas).some((t) => !titulos.includes(t))) return false;
    return titulos.every((t) => (vistas[t] ?? []).join() === esperado[t].join());
}

/** Explica la primera diferencia entre lo que tiene una PC y la verdad. */
function diferencia(p, datos, verdad) {
    if (!datos) return 'sin datos';
    for (const [lista] of SECCIONES[p.tipo]) {
        const a = (datos[lista] ?? []).map((f) => f.documento);
        const b = verdad[lista].map((f) => f.documento);
        const faltan = b.filter((x) => !a.includes(x));
        const sobran = a.filter((x) => !b.includes(x));
        if (faltan.length || sobran.length) return `${lista}: faltan [${faltan.slice(0, 3)}] sobran [${sobran.slice(0, 3)}]`;
        if (a.join() !== b.join()) return `${lista}: mismos documentos en otro orden`;
        const i = datos[lista].findIndex((f, k) => JSON.stringify(f) !== JSON.stringify(verdad[lista][k]));
        if (i >= 0) return `${lista}: ${b[i]} con datos distintos`;
    }
    return 'difiere en otro campo';
}

/** Lo que muestra una ventana: documentos por sección (en orden) y el texto de cada fila. */
const leerVentana = (pagina) => pagina.evaluate(() => {
    const secciones = {};
    const filas = [];
    for (const b of document.querySelectorAll('main button.font-mono')) {
        const titulo = b.closest('section')?.querySelector('h2')?.textContent.trim() ?? '?';
        (secciones[titulo] ??= []).push(b.textContent.trim());
        filas.push(b.closest('tr')?.textContent.replace(/\s+/g, ' ').trim() ?? '');
    }
    return { secciones, filas, oculta: document.hidden };
});

// Facturas temporales: tipo de salida, almacén y zonas de cada una
const PLAN = [
    { despacho: 4, zonas: ['desconocido'] },
    { despacho: 4, zonas: ['Z1', 'Z2'] },
    { despacho: 4, zonas: ['Z2', 'Z3'] },
    { despacho: 4, zonas: ['Z1', 'Z2', 'Z3', 'desconocido'] },
    { despacho: 3, zonas: ['Z1'] },
    { despacho: 3, zonas: ['Z3', 'desconocido'] },
    { despacho: 3, zonas: ['Z2'] },
    { despacho: 3, zonas: ['Z1', 'desconocido'] },
    { despacho: 1, zonas: ['Z1'] },
    { despacho: 1, zonas: ['desconocido'] },
    { despacho: 1, zonas: ['Z2', 'Z3'] },
    { almacen: '08', despacho: 3, zonas: ['Z2'] },
    { almacen: '08', despacho: 4, zonas: ['Z1', 'Z3'] },
    { almacen: '08', despacho: 1, zonas: ['desconocido'] },
    { despacho: 4, zonas: ['Z1'], retirar: true },
    { despacho: 3, zonas: ['desconocido'], impresionExterna: true },
];
const PASOS_ZONA = ['zona:imprimir', 'zona:picking', 'zona:confirmar'];
// Al chocar (2 PCs, misma acción, mismo instante) una gana y la otra recibe uno de estos avisos
const ESPERADOS_AL_CHOCAR = new Set(['EN_PROCESO', 'YA_IMPRESO', 'YA_EN_PICKING', 'YA_CONFIRMADO', 'YA_CHECKEADO', 'YA_CHECK', 'YA_EMBALADO']);

(async () => {
    await u.iniciarApp();
    await u.verificarBasePruebas();
    const ejecutar = r('src/db/ejecutar');
    const zonasRepo = r('src/repositorios/zonas.repo');
    const servicios = {
        zona: (p) => r('src/servicios/zonas.service').listarZona(p.payload.zona),
        maestro: (p) => r('src/servicios/maestro.service').listarMaestro(p.payload.almacen, p.payload.salida),
        despacho: (p) => r('src/servicios/despacho.service').listarDespacho(p.payload.almacen, p.payload.salida),
    };
    const { olvidarTodasLasListas } = r('src/sockets/v2/avisos');
    const { administradores } = r('src/config/env');

    console.log(`Semilla ${SEMILLA} (para repetir: npm run prueba:sincronizacion -- ${CANTIDAD_PCS} ${SEMILLA})`);
    const facturas = await u.facturasLibres(PLAN.length, { desde: 'antiguas' });
    const temporales = facturas.map((f, i) => ({ ...f, almacen: '01', ...PLAN[i], retirado: false }));
    const T = temporales.map((t) => t.documento);
    console.log(`Facturas temporales: ${T.join(', ')}`);

    const esAdmin = (usuario) => administradores.some((a) => a.toLowerCase() === String(usuario).toLowerCase());
    const operarios = (await ejecutar.consulta('select usuario, clave from tbl01_api_almacen_usuarios where len(clave) >= 4 order by usuario'))
        .filter((x) => !esAdmin(x.usuario)).slice(0, 4); // las claves nunca se imprimen
    if (operarios.length < 2) throw new Error('Hacen falta al menos 2 operarios (no administradores) en la base de pruebas');
    const claveAdmin = await u.claveDe('CARLOS');

    const pcs = [];
    const navegadores = [];
    const ventanas = [];
    const registro = { acciones: 0, choques: 0, fallas: [] };

    /** Verdad de cada pantalla, leída directo de la base sin cachés. */
    async function leerVerdades() {
        const verdades = new Map();
        for (const p of PANTALLAS) {
            olvidarTodasLasListas();
            verdades.set(p.id, sinHora(await servicios[p.tipo](p)));
        }
        return verdades;
    }

    /**
     * Espera a que TODAS las PCs y ventanas muestren la verdad actual; luego comprueba que sigan iguales
     * un rato después (sin recargas atrasadas que las vuelvan a desordenar).
     */
    async function converger(titulo, { desde = Date.now(), limiteMs = 10000 } = {}) {
        const verdades = await leerVerdades();
        const textos = new Map([...verdades].map(([id, v]) => [id, JSON.stringify(v)]));
        const esperados = new Map(PANTALLAS.map((p) => [p.id, esperadoEnNavegador(p, verdades.get(p.id))]));
        const cache = new Map();
        const textoDe = (d) => {
            let c = cache.get(d);
            if (!c || c.version !== d.version) { c = { version: d.version, texto: d.datos ? JSON.stringify(sinHora(d.datos)) : null }; cache.set(d, c); }
            return c.texto;
        };
        const pcAlDia = (d) => textoDe(d) === textos.get(d.pantalla);
        const ventanaAlDia = async (v) => {
            try { return coincideNavegador((await leerVentana(v.pagina)).secciones, esperados.get(v.pantalla)); } catch { return false; }
        };

        const tiempos = [];
        const pendientesPC = new Set(pcs);
        const pendientesV = new Set(ventanas);
        while ((pendientesPC.size || pendientesV.size) && Date.now() - desde < limiteMs) {
            for (const d of pendientesPC) if (pcAlDia(d)) { pendientesPC.delete(d); tiempos.push(Date.now() - desde); }
            await Promise.all([...pendientesV].map(async (v) => {
                if (await ventanaAlDia(v)) { pendientesV.delete(v); tiempos.push(Date.now() - desde); }
            }));
            if (pendientesPC.size || pendientesV.size) await esperar(50);
        }
        tiempos.sort((a, b) => a - b);
        const atrasadas = [
            ...[...pendientesPC].map((d) => `${d.nombre} (${diferencia(pantalla(d.pantalla), d.datos, verdades.get(d.pantalla))})`),
            ...[...pendientesV].map((v) => v.nombre),
        ];
        const total = pcs.length + ventanas.length;
        ok(!atrasadas.length, `${titulo}: ${total - atrasadas.length}/${total} pantallas iguales a la base`
            + (tiempos.length ? ` · mediana ${tiempos[Math.floor(tiempos.length / 2)]} ms · máx ${tiempos.at(-1)} ms` : '')
            + (atrasadas.length ? `\n          NO LLEGARON: ${atrasadas.slice(0, 8).join('; ')}${atrasadas.length > 8 ? ` y ${atrasadas.length - 8} más` : ''}` : ''));

        // siguen iguales 1,5 s después y las ventanas de la misma pantalla muestran filas idénticas
        await esperar(1500);
        const despues = await leerVerdades();
        const cambioLaBase = PANTALLAS.some((p) => JSON.stringify(despues.get(p.id)) !== textos.get(p.id));
        const sueltas = pcs.filter((d) => !pcAlDia(d)).map((d) => d.nombre);
        const lecturas = await Promise.all(ventanas.map(async (v) => ({ v, x: await leerVentana(v.pagina).catch(() => null) })));
        for (const { v, x } of lecturas) if (!x || !coincideNavegador(x.secciones, esperados.get(v.pantalla))) sueltas.push(v.nombre);
        const distintas = [];
        for (const p of PANTALLAS) {
            const deEsta = lecturas.filter(({ v, x }) => v.pantalla === p.id && x);
            if (deEsta.length > 1 && new Set(deEsta.map(({ x }) => JSON.stringify(x.filas))).size > 1) distintas.push(p.titulo);
        }
        ok(!cambioLaBase && !sueltas.length && !distintas.length,
            '   …y 1,5 s después siguen todas iguales; las ventanas de una misma pantalla muestran filas idénticas'
            + (cambioLaBase ? ' · LA BASE CAMBIÓ SOLA' : '')
            + (sueltas.length ? ` · SE DESIGUALARON: ${sueltas.slice(0, 6).join(', ')}` : '')
            + (distintas.length ? ` · FILAS DISTINTAS EN: ${distintas.join(', ')}` : ''));
        return verdades;
    }

    const conectadasEn = (id) => pcs.filter((d) => d.pantalla === id && d.conectado());

    /**
     * Una acción hecha desde una PC de la pantalla; con `chocar`, otra PC de la misma pantalla hace la misma
     * acción en el mismo instante: debe ganar exactamente una. Devuelve { usuario, data } del que la hizo.
     */
    async function hacer(evento, payload, { pantallaId, chocar = false }) {
        const disponibles = conectadasEn(pantallaId);
        if (!disponibles.length) { registro.fallas.push(`${evento} ${payload.documento}: no hay PCs conectadas en ${pantallaId}`); return null; }
        const a = elegir(disponibles);
        const b = chocar && disponibles.length > 1 ? elegir(disponibles.filter((x) => x !== a)) : null;
        const actores = [a, b].filter(Boolean);
        const respuestas = await Promise.all(actores.map((d) => d.pedir(evento, { ...payload, clave: d.operario.clave })));
        registro.acciones += actores.length;
        const ganadoras = actores.map((d, i) => ({ d, x: respuestas[i] })).filter(({ x }) => x.ok);
        const perdedoras = respuestas.filter((x) => !x.ok);
        if (b) {
            registro.choques++;
            if (ganadoras.length !== 1 || perdedoras.some((x) => !ESPERADOS_AL_CHOCAR.has(x.error?.codigo))) {
                registro.fallas.push(`choque ${evento} ${payload.documento}: ${ganadoras.length} ganaron · ${perdedoras.map((x) => `${x.error?.codigo} ${x.error?.mensaje}`).join(' | ')}`);
            }
        } else if (!ganadoras.length) {
            registro.fallas.push(`${evento} ${payload.documento}: ${perdedoras[0].error?.codigo} ${perdedoras[0].error?.mensaje}`);
        }
        return ganadoras[0] ? { usuario: ganadoras[0].d.operario.usuario, data: ganadoras[0].x.data } : null;
    }

    try {
        // ======================= PCs simuladas y navegadores =======================
        const reparto = repartir(CANTIDAD_PCS);
        reparto.forEach((p, i) => {
            const d = u.equipo(`PC${String(i + 1).padStart(2, '0')} ${p.titulo}`, p.vista, p.evento, p.payload);
            d.pantalla = p.id;
            d.operario = operarios[i % operarios.length];
            pcs.push(d);
        });
        let t0 = Date.now();
        await Promise.all(pcs.map((d) => d.conectar()));
        console.log(`\n== ${pcs.length} PCs simuladas conectadas y con su pantalla cargada en ${Date.now() - t0} ms`);
        console.log(`   ${PANTALLAS.map((p) => `${p.titulo}: ${pcs.filter((d) => d.pantalla === p.id).length}`).join(' · ')}`);

        // 3 Chrome (3 PCs reales): cada uno con 3 pestañas (2 quedan atrás, ocultas) y 2 ventanas aparte
        const PLAN_CHROME = [
            { pc: 'Chrome A', pestanas: ['zona-desconocido', 'maestro-principal', 'despacho-principal-P'], ventanas: ['zona-z1', 'maestro-ventanilla'] },
            { pc: 'Chrome B', pestanas: ['zona-z2', 'zona-desconocido', 'despacho-principal-L'], ventanas: ['maestro-principal', 'despacho-mym-P'] },
            { pc: 'Chrome C', pestanas: ['zona-mym', 'maestro-mym', 'despacho-mym-L'], ventanas: ['zona-z3', 'maestro-ventanilla'] },
        ];
        await Promise.all(PLAN_CHROME.map(async (plan) => {
            const nav = await u.abrirNavegador();
            navegadores.push(nav);
            for (const id of plan.pestanas) ventanas.push({ nombre: `${plan.pc} pestaña ${pantalla(id).titulo}`, pantalla: id, pagina: await nav.abrir(pantalla(id).hash) });
            for (const id of plan.ventanas) ventanas.push({ nombre: `${plan.pc} ventana ${pantalla(id).titulo}`, pantalla: id, pagina: await nav.abrirVentana(pantalla(id).hash) });
        }));
        const ocultas = (await Promise.all(ventanas.map((v) => v.pagina.evaluate(() => document.hidden)))).filter(Boolean).length;
        ok(ocultas >= 3, `${ventanas.length} ventanas y pestañas de Chrome abiertas (${ventanas.length - ocultas} a la vista, ${ocultas} pestañas atrás, ocultas)`);

        // ======================= 0. Al abrir =======================
        console.log('\n0) Al abrir, sin cambios');
        await converger('todas muestran lo mismo que la base');

        // ======================= 1. Llegada =======================
        console.log(`\n1) El sistema externo programa ${temporales.length} facturas nuevas, una tras otra (sin aviso de la app: las detecta el vigía)`);
        const ordenLlegada = mezclar(temporales);
        for (const t of ordenLlegada) {
            await u.programar(t, { almacen: t.almacen, despacho: t.despacho, zonas: t.zonas });
            await esperar(100 + Math.floor(azar() * 200));
        }
        let verdades = await converger('las 16 aparecen en todas las pantallas que corresponden', { limiteMs: 15000 });

        // orden de llegada: las nuevas quedan abajo, en el orden en que llegaron, en maestros y en "Por imprimir"
        const posicion = new Map(ordenLlegada.map((t, i) => [t.documento, i]));
        const ordenMal = [];
        for (const p of PANTALLAS.filter((x) => x.tipo !== 'despacho')) {
            const lista = (p.tipo === 'maestro' ? verdades.get(p.id).documentos : verdades.get(p.id).imprimir).map((f) => f.documento);
            const nuevas = lista.filter((doc) => posicion.has(doc));
            const enOrden = nuevas.every((doc, i) => i === 0 || posicion.get(nuevas[i - 1]) < posicion.get(doc));
            const alFinal = lista.slice(lista.length - nuevas.length).every((doc) => posicion.has(doc));
            if (!nuevas.length || !enOrden || !alFinal) ordenMal.push(p.titulo);
        }
        ok(!ordenMal.length, `orden de llegada: en los 3 maestros y en "Por imprimir" de las 5 zonas las nuevas quedan abajo, en el orden en que llegaron (la más antigua arriba) ${ordenMal.join(', ')}`);

        // ======================= 2. Tormenta en las zonas =======================
        console.log('\n2) Tormenta en las zonas: imprimir → picking → confirmar en todas a la vez, con choques, cortes de red, una impresión externa, un retiro y cambios de pantalla');
        const zonaDe = (z) => (z === 'desconocido' ? 'desconocido' : z.toLowerCase());
        const trabajos = temporales.flatMap((t) => (t.almacen === '08'
            ? [{ t, zona: 'mym', pantallaId: 'zona-mym', paso: 0, actores: [] }]
            : t.zonas.map((z) => ({ t, zona: zonaDe(z), pantallaId: `zona-${zonaDe(z)}`, paso: 0, actores: [] }))));

        // impresión hecha fuera de la app (otro programa / la versión anterior): sin aviso, la detecta el vigía
        const externa = trabajos.find((w) => w.t.impresionExterna);
        await ejecutar.enTransaccion((tx) => zonasRepo.marcarImpreso(tx, externa.t.documento, 'desconocido', 'OTRO PROGRAMA'));
        externa.paso = 1;
        externa.actores[0] = 'OTRO PROGRAMA';

        // una PC de Zona 2 cambiará a Zona 3 en medio; las que pierden la red nunca son la primera de su pantalla
        const pcZ2 = pcs.filter((d) => d.pantalla === 'zona-z2').at(-1);
        const candidatasACortar = PANTALLAS.filter((p) => pcs.filter((d) => d.pantalla === p.id).length >= 3)
            .flatMap((p) => pcs.filter((d) => d.pantalla === p.id).slice(1))
            .filter((d) => d !== pcZ2);
        const cortadas = mezclar(candidatasACortar).slice(0, 8);
        let ola = 0;
        let reconectadas = false;
        const reconectar = async () => {
            if (reconectadas) return;
            reconectadas = true;
            await Promise.all(cortadas.map((d) => d.conectar()));
            console.log(`   · las ${cortadas.length} PCs sin red vuelven a conectarse`);
        };
        const pendientes = () => trabajos.filter((w) => w.paso < PASOS_ZONA.length && !w.t.retirado);
        while (pendientes().length && ola < 20) {
            ola++;
            if (ola === 2) {
                cortadas.forEach((d) => d.cortar());
                console.log(`   · ${cortadas.length} PCs pierden la red: ${cortadas.map((d) => d.nombre).join(', ')}`);
                // una PC y una pestaña pasan de Zona 2 a Zona 3 en medio de la tormenta
                await pcZ2.cambiarA('z3', 'zona:listar', { zona: 'z3' });
                pcZ2.pantalla = 'zona-z3';
                pcZ2.nombre = pcZ2.nombre.replace('Zona 2', 'Zona 2→3');
                const pestanaZ2 = ventanas.find((v) => v.pantalla === 'zona-z2');
                await pestanaZ2.pagina.evaluate(() => { location.hash = '#/zona/z3'; });
                pestanaZ2.pantalla = 'zona-z3';
                pestanaZ2.nombre = pestanaZ2.nombre.replace('Zona 2', 'Zona 2→3');
                console.log(`   · ${pcZ2.nombre} y "${pestanaZ2.nombre}" cambian a Zona 3`);
            }
            if (ola === 3) {
                const aRetirar = temporales.find((t) => t.retirar);
                const admin = u.cliente();
                await admin.conectar();
                const entro = await admin.pedir('opciones:entrar', { pantalla: 'retirar-documento', clave: claveAdmin });
                const ret = await admin.pedir('documento:retirar', { documento: aRetirar.documento, motivo: 'Factura anulada (prueba de sincronización)', confirmacion: aRetirar.documento });
                admin.cerrar();
                ok(entro.ok && ret.ok, `   · un administrador retira ${aRetirar.documento} en pleno picking ${ret.ok ? '' : ret.error?.mensaje ?? entro.error?.mensaje}`);
                aRetirar.retirado = true;
            }
            if (ola === 5) await reconectar();
            const tanda = pendientes().filter(() => azar() < 0.75);
            await Promise.all(tanda.map(async (w) => {
                const hecho = await hacer(PASOS_ZONA[w.paso], { documento: w.t.documento, zona: w.zona }, { pantallaId: w.pantallaId, chocar: azar() < 0.3 });
                if (hecho) { w.actores[w.paso] = hecho.usuario; w.paso++; }
            }));
            await esperar(Math.floor(azar() * 300)); // sin esperar a que las pantallas se actualicen
        }
        await reconectar();
        const finTormenta = Date.now();
        ok(!pendientes().length, `tormenta: ${ola} olas, ${registro.acciones} acciones (${registro.choques} choques de 2 PCs en el mismo documento)`);
        verdades = await converger('después de la tormenta todas muestran lo mismo que la base', { desde: finTormenta, limiteMs: 15000 });

        // quién hizo cada paso: el que aparece en TODAS las pantallas es el que realmente lo hizo
        const quienMal = [];
        for (const w of trabajos.filter((x) => !x.t.retirado)) {
            const fila = verdades.get(w.pantallaId).picking.find((f) => f.documento === w.t.documento);
            if (!fila || fila.impresoPor !== w.actores[0] || fila.pickeadoPor !== w.actores[1]) {
                quienMal.push(`${w.t.documento} ${w.zona}: ${fila ? `${fila.impresoPor}/${fila.pickeadoPor}` : 'no está en picking'} ≠ ${w.actores[0]}/${w.actores[1]}`);
            }
        }
        ok(!quienMal.length, `"impreso por" y "picking por" muestran a quien realmente lo hizo (${trabajos.length - 1} zonas) ${quienMal.slice(0, 3).join('; ')}`);
        const vivos = temporales.filter((t) => !t.retirado).map((t) => t.documento);
        const params = Object.fromEntries(vivos.map((d, i) => [`d${i}`, V(d)]));
        const repetidos = await ejecutar.consulta(`select documento, count(*) n from tbl01_api_documento_tiempos
            where documento in (${vivos.map((_, i) => `@d${i}`).join(',')}) group by documento having count(*) > 1`, params);
        ok(!repetidos.length, `cada documento tiene una sola fila de tiempos, aunque lo imprimieran varias zonas a la vez ${repetidos.map((x) => `${x.documento}:${x.n}`).join(' ')}`);

        // ======================= 3. Checking =======================
        console.log('\n3) Checking de todas a la vez desde Ventanilla, Principal General y M&M General (con choques)');
        const maestroDe = (t) => (t.despacho === 1 ? 'maestro-ventanilla' : t.almacen === '08' ? 'maestro-mym' : 'maestro-principal');
        const listas = temporales.filter((t) => !t.retirado);
        const listosAntes = listas.filter((t) => verdades.get(maestroDe(t)).documentos.find((f) => f.documento === t.documento)?.etapa === 'listo');
        ok(listosAntes.length === listas.length, `las ${listas.length} figuran "listo para checking" en su maestro`);
        let antes = registro.fallas.length;
        t0 = Date.now();
        await Promise.all(listas.map((t) => hacer('maestro:checking', { documento: t.documento }, { pantallaId: maestroDe(t), chocar: azar() < 0.4 })));
        ok(registro.fallas.length === antes, `${listas.length} checking simultáneos: cada uno registrado una sola vez ${registro.fallas.slice(antes).join(' | ')}`);
        await converger('tras el checking (Ventanilla: salen; Principal y M&M: pasan a "Check de despacho")', { desde: t0 });

        // ======================= 4 y 5. Despacho =======================
        const deDespacho = listas.filter((t) => t.despacho !== 1);
        const despachoDe = (t) => ({
            pantallaId: `despacho-${t.almacen === '08' ? 'mym' : 'principal'}-${t.despacho === 3 ? 'L' : 'P'}`,
            payload: { documento: t.documento, almacen: t.almacen === '08' ? 'mym' : 'principal', salida: t.despacho === 3 ? 'L' : 'P' },
        });
        for (const [paso, evento, texto] of [[4, 'despacho:check', 'check de despacho'], [5, 'despacho:embalar', 'embalado']]) {
            console.log(`\n${paso}) ${texto} de las ${deDespacho.length} a la vez en las 4 pantallas de Despacho (con choques)`);
            antes = registro.fallas.length;
            t0 = Date.now();
            await Promise.all(deDespacho.map((t) => {
                const { pantallaId, payload } = despachoDe(t);
                return hacer(evento, payload, { pantallaId, chocar: azar() < 0.4 });
            }));
            ok(registro.fallas.length === antes, `${deDespacho.length} ${texto} simultáneos: cada uno registrado una sola vez ${registro.fallas.slice(antes).join(' | ')}`);
            verdades = await converger(`tras el ${texto}`, { desde: t0 });
        }
        const quedan = PANTALLAS.flatMap((p) => SECCIONES[p.tipo].flatMap(([lista]) => verdades.get(p.id)[lista]
            .filter((f) => T.includes(f.documento)).map((f) => `${f.documento} en ${p.titulo}`)));
        ok(!quedan.length, `al final ninguna pantalla muestra las facturas de la prueba ${quedan.slice(0, 4).join(', ')}`);

        // ======================= Resumen =======================
        const cargas = pcs.flatMap((d) => d.tiempos).sort((a, b) => a - b);
        // a una PC sin red se le pueden cortar consultas en curso (esperado)
        const errores = pcs.flatMap((d) => d.errores.filter((e) => !(d.fueCortado && ['DESCONECTADO', 'SIN_CONEXION'].includes(e))).map((e) => `${d.nombre}: ${e}`));
        const erroresNav = navegadores.flatMap((n) => n.errores);
        console.log('\n== Resumen');
        console.log(`   ${pcs.length} PCs simuladas + ${ventanas.length} ventanas/pestañas de Chrome · ${registro.acciones} acciones · ${registro.choques} choques`);
        console.log(`   recargas de lista: ${cargas.length} · mediana ${cargas[Math.floor(cargas.length / 2)]} ms · p95 ${cargas[Math.floor(cargas.length * 0.95)]} ms · máx ${cargas.at(-1)} ms`);
        ok(!registro.fallas.length, `ninguna acción falló sin motivo ${registro.fallas.slice(0, 5).join(' | ')}`);
        ok(!errores.length, `sin errores en las PCs simuladas ${errores.slice(0, 8).join(', ')}`);
        ok(!erroresNav.length, `sin errores en los navegadores ${erroresNav.slice(0, 5).join(' | ')}`);
    } finally {
        pcs.forEach((d) => d.cerrar());
        await Promise.all(navegadores.map((n) => n.cerrar().catch(() => {})));
        ok(await u.quitarDeApp(T) === 0, `limpieza: las ${T.length} facturas temporales se quitaron de las tablas de la app`);
    }
    terminar();
})().catch((e) => { console.error('ERROR', e); process.exit(1); });
