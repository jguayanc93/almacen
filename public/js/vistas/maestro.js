// Pantallas maestro: Ventanilla, Almacén Principal y M&M (General).
//
// UNA tabla con los documentos sin checking, en orden de llegada. Cada documento muestra:
//  - su salida abreviada (V Ventanilla, L Local con su ruta, P Provincia);
//  - el avance de cada zona (por imprimir → impreso → en picking → confirmado) y quién hizo ese paso;
//  - el botón "Hacer checking" cuando todas sus zonas están confirmadas (la fila se resalta).
// Arriba, filtros con contador (Sin empezar / En proceso / Listos para checking) y "Listos primero".
// Ventanilla recibe facturas de los dos almacenes: por defecto muestra solo las del Principal y la casilla
// "Mostrar también M&M" agrega las de M&M (cada PC lo recuerda).
// Se sincroniza sola (ver componentes/sincronizacion.js).
import { el, vaciar } from '../dom.js';
import { pedir, pedirConClave } from '../api.js';
import { toast } from '../ui/toast.js';
import { crearIcono } from '../menu.js';
import { crearTabla } from '../componentes/tabla.js';
import { crearSincronizacion, crearBuscador, barraVista } from '../componentes/sincronizacion.js';
import { botonDocumento, crearContador, actualizarContador, tarjeta } from '../componentes/piezas.js';
import { vistaRuta, vistaTipo, crearFiltro } from '../formato.js';
import { listosPrimero, usarListosPrimero, ventanillaConMyM, usarVentanillaConMyM } from '../ui/preferencias.js';

const ALMACEN_MYM = 'M&M';

// Filtros por etapa del documento (la etapa la calcula el servidor)
const ETAPAS = [
    { id: 'todos', titulo: 'Todos', vacio: 'No hay documentos programados.' },
    { id: 'sin-empezar', titulo: 'Sin empezar', vacio: 'No hay documentos sin empezar.' },
    { id: 'en-proceso', titulo: 'En proceso', vacio: 'No hay documentos en proceso.' },
    { id: 'listo', titulo: 'Listos para checking', vacio: 'No hay documentos listos para checking.' },
];

// Paso de una zona -> texto, ícono y color (clases escritas completas para que Tailwind las incluya)
const PASOS = {
    imprimir: { texto: 'Por imprimir', icono: 'reloj', clase: 'paso-imprimir' },
    impreso: { texto: 'Impreso', icono: 'impresora', clase: 'paso-impreso' },
    picking: { texto: 'En picking', icono: 'caja', clase: 'paso-picking' },
    confirmado: { texto: 'Confirmado', icono: 'check', clase: 'paso-confirmado' },
};

const SALIDAS = {
    V: { nombre: 'Ventanilla', clase: 'salida-V' },
    L: { nombre: 'Local', clase: 'salida-L' },
    P: { nombre: 'Provincia', clase: 'salida-P' },
};

/** Una zona con su paso y quién lo hizo: "Zona 2 / En picking · LUIS". */
function pasoZona(zona) {
    const paso = PASOS[zona.paso] ?? PASOS.imprimir;
    return el('div', { class: `paso-zona ${paso.clase}`, dataset: { zona: zona.id, paso: zona.paso } },
        el('span', { class: 'paso-nombre' }, crearIcono(paso.icono, 'h-3.5 w-3.5'), zona.nombre),
        el('span', { class: 'paso-detalle' }, zona.usuario ? `${paso.texto} · ${zona.usuario}` : paso.texto),
    );
}

function avanceZonas(fila) {
    if (!fila.zonas.length) return el('span', { class: 'text-slate-400' }, '—');
    return el('div', { class: 'flex flex-wrap gap-1.5' }, fila.zonas.map(pasoZona));
}

/** Salida abreviada; Local con su ruta. En Ventanilla se marcan las de M&M (las demás son del Principal). */
function vistaSalida(fila, { esVentanilla }) {
    const conocida = SALIDAS[fila.salida];
    const letra = el('span', { class: `salida ${conocida?.clase ?? ''}`, title: conocida?.nombre ?? 'Salida desconocida' }, fila.salida);
    let detalle = null;
    if (fila.salida === 'L' && fila.ruta) detalle = vistaRuta(fila.ruta, { documento: fila.documento });
    else if (esVentanilla && fila.almacen === ALMACEN_MYM) detalle = el('span', { class: 'badge-ambar', title: 'Factura del Almacén M&M' }, 'M&M');
    return el('div', { class: 'flex items-center gap-2' }, letra, detalle);
}

/** Lo que falta cuando todavía no se puede hacer el checking. */
function textoPendiente(fila) {
    if (fila.etapa === 'sin-empezar') return 'Sin empezar';
    const faltan = fila.zonas.length - fila.confirmadas;
    if (fila.zonas.length <= 1 || faltan < 1) return 'En proceso';
    return faltan === 1 ? 'Falta 1 zona' : `Faltan ${faltan} zonas`;
}

export function montar(contenedor, { pantalla }) {
    const { almacen, salida } = pantalla.parametros;
    const esVentanilla = almacen === 'ventanilla';

    let datos = null;
    let filtro = null;
    let etapa = 'todos';
    let primeroListos = listosPrimero();
    let conMyM = esVentanilla && ventanillaConMyM();
    const enProceso = new Set();

    // ---------- Tabla ----------
    const contador = crearContador();
    const tabla = crearTabla({
        titulo: 'Documentos sin checking',
        claseFila: (f) => (f.etapa === 'listo' ? 'fila-lista' : null),
        columnas: [
            { titulo: 'Llegada', valor: (f) => el('div', { class: 'whitespace-nowrap' }, el('div', {}, f.fecha), el('div', { class: 'text-xs text-slate-500' }, f.hora)) },
            { titulo: 'Documento', valor: (f) => el('div', {}, vistaTipo(f.tipo), el('div', {}, botonDocumento(f))) },
            { titulo: 'Cliente', valor: (f) => f.cliente, clase: 'min-w-[11rem]' },
            { titulo: 'Salida', valor: (f) => vistaSalida(f, { esVentanilla }) },
            { titulo: 'Avance por zona', valor: avanceZonas },
            { titulo: 'Acción', valor: accion, clase: 'text-right', fija: true },
        ],
    });

    function accion(fila) {
        if (fila.etapa !== 'listo') {
            return el('span', { class: `whitespace-nowrap text-xs ${fila.etapa === 'sin-empezar' ? 'text-slate-400' : 'text-slate-600'}` }, textoPendiente(fila));
        }
        const ocupado = enProceso.has(fila.documento);
        return el('button', {
            type: 'button', class: 'btn-primario btn-sm whitespace-nowrap', disabled: ocupado,
            onclick: () => hacerChecking(fila),
        }, ocupado ? 'Procesando…' : 'Hacer checking');
    }

    // ---------- Filtros ----------
    const botonesEtapa = new Map(ETAPAS.map((e) => {
        const cantidad = el('span', { class: 'cantidad' }, '0');
        const boton = el('button', {
            type: 'button', class: 'filtro-etapa', 'aria-pressed': String(e.id === etapa), dataset: { etapa: e.id },
            onclick: () => { etapa = e.id; pintar(); },
        }, e.id === 'listo' ? el('span', { class: 'h-2 w-2 rounded-full bg-emerald-500', 'aria-hidden': 'true' }) : null, e.titulo, cantidad);
        return [e.id, { boton, cantidad }];
    }));
    const casillaListos = el('input', {
        type: 'checkbox', id: 'listos-primero', class: 'h-4 w-4 accent-indigo-600', checked: primeroListos,
        onchange: () => { primeroListos = casillaListos.checked; usarListosPrimero(primeroListos); pintar(); },
    });
    const opcion = (casilla, ...texto) => el('label', { for: casilla.id, class: 'inline-flex cursor-pointer select-none items-center gap-2 text-sm text-slate-700' }, casilla, ...texto);

    // Ventanilla: incluir las facturas de M&M (con cuántas hay, para saber que existen aunque no se vean)
    const cantidadMyM = el('span', { class: 'badge-gris' }, '0');
    const casillaMyM = esVentanilla ? el('input', {
        type: 'checkbox', id: 'ventanilla-con-mym', class: 'h-4 w-4 accent-indigo-600', checked: conMyM,
        onchange: () => { conMyM = casillaMyM.checked; usarVentanillaConMyM(conMyM); pintar(); },
    }) : null;

    const barraFiltros = el('div', { class: 'barra-filtros flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-4 py-2.5 sm:px-5' },
        el('div', { class: 'flex flex-wrap gap-2', role: 'group', 'aria-label': 'Filtrar por estado' },
            [...botonesEtapa.values()].map((b) => b.boton)),
        el('div', { class: 'flex flex-wrap items-center gap-x-5 gap-y-2' },
            casillaMyM ? opcion(casillaMyM, 'Mostrar también M&M', cantidadMyM) : null,
            opcion(casillaListos, 'Listos primero'),
        ),
    );

    // ---------- Acciones ----------
    async function hacerChecking(fila) {
        if (enProceso.has(fila.documento)) return;
        enProceso.add(fila.documento);
        pintar();
        try {
            const r = await pedirConClave('maestro:checking', { documento: fila.documento }, {
                titulo: `Checking de ${fila.documento}`,
                descripcion: `${fila.cliente ? `${fila.cliente}. ` : ''}${esVentanilla
                    ? 'Al confirmar, el documento queda listo para entregarse por ventanilla.'
                    : 'Al confirmar, el documento pasa a Despacho.'}`,
            });
            toast.exito(r.aDespacho
                ? `${r.documento} pasó a Despacho. Checking registrado por ${r.usuario}.`
                : `Checking de ${r.documento} registrado por ${r.usuario}.`);
        } catch (e) {
            toast.error(e);
        } finally {
            enProceso.delete(fila.documento);
            await sync.cargar();
        }
    }

    // ---------- Datos ----------
    function pintar() {
        if (!datos) return;
        let documentos = datos.documentos;
        if (esVentanilla) {
            const deMyM = documentos.filter((f) => f.almacen === ALMACEN_MYM).length;
            cantidadMyM.textContent = String(deMyM);
            if (!conMyM) documentos = documentos.filter((f) => f.almacen !== ALMACEN_MYM);
        }
        const buscados = filtro ? documentos.filter(filtro) : documentos;
        const cantidades = { todos: buscados.length, 'sin-empezar': 0, 'en-proceso': 0, listo: 0 };
        for (const f of buscados) cantidades[f.etapa] = (cantidades[f.etapa] ?? 0) + 1;
        for (const [id, { boton, cantidad }] of botonesEtapa) {
            boton.setAttribute('aria-pressed', String(id === etapa));
            cantidad.textContent = String(cantidades[id] ?? 0);
        }

        let visibles = etapa === 'todos' ? buscados : buscados.filter((f) => f.etapa === etapa);
        const agrupar = primeroListos && etapa === 'todos' && cantidades.listo > 0;
        if (agrupar) {
            // orden estable: los listos arriba, cada grupo en orden de llegada
            visibles = [...visibles.filter((f) => f.etapa === 'listo'), ...visibles.filter((f) => f.etapa !== 'listo')];
        }
        tabla.actualizar(visibles, {
            vacio: filtro ? 'Ningún documento coincide con la búsqueda.' : ETAPAS.find((e) => e.id === etapa).vacio,
            agrupar: agrupar ? (f) => (f.etapa === 'listo' ? 'Listos para checking' : 'Pendientes') : null,
        });
        actualizarContador(contador, visibles.length, documentos.length, Boolean(filtro) || etapa !== 'todos');
    }

    const sync = crearSincronizacion({
        obtener: () => pedir('maestro:listar', { almacen, salida }),
        alRecibir: (d) => { datos = d; pintar(); },
        alFallarSinDatos: (e) => tabla.error(`No se pudo cargar (${e.message}). Reintentando…`),
    });

    // ---------- Armado ----------
    const buscador = crearBuscador({ id: 'buscar-maestro', alCambiar: (texto) => { filtro = crearFiltro(texto); pintar(); } });

    vaciar(contenedor,
        el('div', { class: 'space-y-4' },
            barraVista(buscador, sync.indicador),
            tarjeta({
                titulo: 'Documentos sin checking',
                descripcion: `En orden de llegada. Cada zona muestra su paso y quién lo hizo; con todas las zonas confirmadas se habilita el checking${
                    esVentanilla ? ' y el documento queda listo para entregarse por ventanilla.' : ', que pasa el documento a Despacho.'}`,
                contador, tabla, barra: barraFiltros,
            }),
        ),
    );

    tabla.cargando();
    sync.cargar();
    return sync.detener;
}
