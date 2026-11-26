// Presentación compartida: zonas, estados, ruta, tipo de comprobante y búsqueda.
import { el } from './dom.js';
import { enlaces } from './menu.js';

const NOMBRE_ZONA = { z1: 'Zona 1', z2: 'Zona 2', z3: 'Zona 3', desconocido: 'Desconocido' };

export function nombreZona(zona) {
    return NOMBRE_ZONA[String(zona ?? '').trim().toLowerCase()] ?? zona;
}

export function chipsZonas(zonas = []) {
    if (!zonas.length) return el('span', { class: 'text-slate-400' }, '—');
    return el('div', { class: 'flex flex-wrap gap-1' }, zonas.map((z) => el('span', { class: 'badge-gris' }, nombreZona(z))));
}

// Estados que escriben los SP en tbl01_api_documento_estado
const ESTADOS = [
    [/^NO COMENSADO/, 'No comenzado', 'badge-gris'],
    [/^IMPRESO\s*(.*)$/, 'Impreso', 'badge-azul'],
    [/^PICKING INICIADO\s*(.*)$/, 'Picking iniciado', 'badge-ambar'],
    [/^ZONA\s+(.+?)\s+TERMINADA/, 'Zona terminada', 'badge-azul'],
    [/^PICKING TERMINADO/, 'Picking terminado', 'badge-verde'],
    [/^CHECKING TERMINADO/, 'Checking terminado', 'badge-verde'],
    [/^CHECK DESPACHO/, 'Check de despacho', 'badge-verde'],
    [/^EMBALADO/, 'Embalado', 'badge-verde'],
    [/^RETIRADO/, 'Retirado', 'badge-rojo'],
];

/** Badge con texto legible; la zona (si la hay) se agrega al final: "Impreso · Zona 2". */
export function badgeEstado(estado) {
    const texto = String(estado ?? '').trim().toUpperCase();
    for (const [patron, etiqueta, clase] of ESTADOS) {
        const encontrado = texto.match(patron);
        if (encontrado) {
            const zona = encontrado[1] ? ` · ${nombreZona(encontrado[1])}` : '';
            return el('span', { class: clase, title: estado }, `${etiqueta}${zona}`);
        }
    }
    return el('span', { class: 'badge-gris' }, estado || 'Sin estado');
}

/** Atajo a "Rutas de clientes" con la dirección de la factura marcada. */
export function enlaceAsignarRuta(documento) {
    return el('a', {
        href: enlaces.asignarRuta(documento), class: 'whitespace-nowrap text-xs font-semibold text-indigo-700 hover:underline',
        title: 'Abrir Rutas de clientes con la dirección de esta factura',
    }, 'Asignar ruta');
}

/**
 * Ruta de entrega: "NORTE / San Miguel" o "Sin asignar" con el motivo al pasar el mouse.
 * Con `documento`, si no tiene ruta se agrega el atajo "Asignar ruta".
 */
export function vistaRuta(ruta, { documento = null } = {}) {
    if (!ruta) return el('span', { class: 'text-slate-400' }, '—');
    if (!ruta.asignada) {
        const sinRuta = el('span', { class: 'badge-gris cursor-help', title: ruta.motivo }, 'Sin asignar');
        return documento ? el('div', { class: 'flex flex-wrap items-center gap-2' }, sinRuta, enlaceAsignarRuta(documento)) : sinRuta;
    }
    return el('div', {},
        el('div', { class: 'font-medium text-slate-900' }, ruta.zona || '—'),
        ruta.referencia ? el('div', { class: 'text-xs text-slate-500' }, ruta.referencia) : null,
    );
}

/** "Factura" en texto suave; "Gratuita" resaltada porque se trata distinto. */
export function vistaTipo(tipo) {
    return tipo === 'Gratuita'
        ? el('span', { class: 'badge-ambar' }, 'Gratuita')
        : el('span', { class: 'text-[11px] font-medium uppercase tracking-wide text-slate-500' }, tipo);
}

const sinTildes = (texto) => String(texto ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** Búsqueda por factura o cliente: todas las palabras escritas deben aparecer (sin importar tildes ni mayúsculas). */
export function crearFiltro(texto) {
    const palabras = sinTildes(texto).split(/\s+/).filter(Boolean);
    if (!palabras.length) return null;
    return (fila) => {
        const donde = sinTildes(`${fila.documento} ${fila.cliente}`);
        return palabras.every((p) => donde.includes(p));
    };
}
