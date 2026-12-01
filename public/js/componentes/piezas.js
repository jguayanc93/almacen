// Piezas comunes de las vistas de documentos (maestros y zonas).
import { el } from '../dom.js';
import { abrirDocumento } from '../ui/panelDocumento.js';
import { crearIcono } from '../menu.js';
import { tablaPlegada, plegarTabla } from '../ui/preferencias.js';

/** Número de documento como botón: abre el panel de detalle. */
export function botonDocumento(fila) {
    return el('button', {
        type: 'button',
        class: 'whitespace-nowrap font-mono font-semibold text-indigo-700 underline-offset-2 hover:underline',
        title: 'Ver detalle del documento',
        onclick: () => abrirDocumento(fila.documento),
    }, fila.documento);
}

function armarDocumentoYCliente(fila, anchoCliente) {
    return el('div', { class: 'min-w-0' },
        botonDocumento(fila),
        fila.cliente ? el('div', { class: `${anchoCliente} truncate text-xs text-slate-500`, title: fila.cliente }, fila.cliente) : null,
    );
}

/** Documento con el cliente debajo, en letra pequeña. */
export const documentoYCliente = (fila) => armarDocumentoYCliente(fila, 'max-w-xs');

/**
 * Igual, para las tablas que van lado a lado en pantallas anchas (2xl): el cliente se acorta más
 * (completo al pasar el mouse) para que la tabla entre sin desplazarse a los costados.
 */
export const documentoYClienteLado = (fila) => armarDocumentoYCliente(fila, 'max-w-xs 2xl:max-w-[13rem]');

/** Contador de la cabecera de una tarjeta; oculto hasta que llegan los datos. */
export function crearContador() {
    return el('span', { class: 'badge-gris hidden' });
}

/** "7" o, con filtro, "2 de 7" resaltado. */
export function actualizarContador(contador, visibles, total, conFiltro) {
    contador.textContent = conFiltro ? `${visibles} de ${total}` : String(total);
    contador.className = conFiltro && visibles !== total ? 'badge-azul' : 'badge-gris';
}

/** Tarjeta con título, descripción, contador y la tabla (opcional: una barra entre la cabecera y la tabla). */
export function tarjeta({ titulo, descripcion, contador, tabla, barra = null }) {
    return el('section', { class: 'tarjeta overflow-hidden' },
        el('header', { class: 'cabecera-tarjeta flex items-start justify-between gap-3 border-b border-slate-200 px-4 py-3 sm:px-5' },
            el('div', {},
                el('h2', { class: 'text-base font-semibold text-slate-900' }, titulo),
                el('p', { class: 'descripcion-tarjeta text-xs text-slate-500' }, descripcion),
            ),
            contador,
        ),
        barra,
        tabla.elemento,
    );
}

let numeroTarjeta = 0;

/**
 * Tarjeta que se puede minimizar (botón ▾/▸ en el título). Minimizada queda solo la cabecera con el
 * contador, que se sigue actualizando, y "+N nuevos" si llegan documentos que no estaban al minimizarla.
 * Cada PC recuerda si la dejó minimizada (`id` único por pantalla y tabla, p.ej. 'zona-z2.imprimir').
 *
 * const t = tarjetaPlegable({ id, titulo, descripcion, contador, tabla });
 * contenedor.append(t.elemento); ... t.documentos(lista.map((f) => f.documento)) en cada recarga.
 */
export function tarjetaPlegable({ id, titulo, descripcion, contador, tabla }) {
    const idCuerpo = `tarjeta-cuerpo-${++numeroTarjeta}`;
    let plegada = tablaPlegada(id);
    let vistos = null; // documentos que había al minimizar (o al abrir la pantalla ya minimizada)
    let ultimos = [];

    const flecha = crearIcono('flecha', 'h-4 w-4 text-slate-500 transition-transform');
    const boton = el('button', {
        type: 'button', class: 'boton-plegar', 'aria-controls': idCuerpo,
        onclick: () => plegar(!plegada),
    }, flecha, titulo);
    // (clase "hidden" y no el atributo: .badge pone display y le ganaría al atributo)
    const nuevos = el('span', { class: 'aviso-nuevos badge-ambar hidden', role: 'status' });
    const textoAyuda = el('p', { class: 'descripcion-tarjeta text-xs text-slate-500' }, descripcion);
    const cuerpo = el('div', { id: idCuerpo }, tabla.elemento);
    const seccion = el('section', { class: 'tarjeta overflow-hidden', dataset: { tarjeta: id } },
        el('header', { class: 'cabecera-tarjeta flex items-start justify-between gap-3 border-b border-slate-200 px-4 py-3 sm:px-5' },
            el('div', {}, el('h2', { class: 'text-base font-semibold text-slate-900' }, boton), textoAyuda),
            el('div', { class: 'flex items-center gap-2' }, nuevos, contador),
        ),
        cuerpo,
    );

    function mostrarNuevos() {
        const cantidad = plegada && vistos ? ultimos.filter((d) => !vistos.has(d)).length : 0;
        nuevos.classList.toggle('hidden', cantidad === 0);
        nuevos.textContent = cantidad === 1 ? '+1 nuevo' : `+${cantidad} nuevos`;
    }

    function aplicar() {
        seccion.classList.toggle('tarjeta-plegada', plegada);
        cuerpo.hidden = plegada;
        textoAyuda.hidden = plegada;
        flecha.classList.toggle('rotate-90', !plegada);
        boton.setAttribute('aria-expanded', String(!plegada));
        boton.title = plegada ? 'Mostrar la tabla' : 'Minimizar la tabla';
        mostrarNuevos();
    }

    function plegar(valor) {
        plegada = valor;
        vistos = plegada ? new Set(ultimos) : null;
        plegarTabla(id, plegada);
        aplicar();
    }

    /** Documentos de la tabla (sin filtro de búsqueda) en cada recarga: calcula los "nuevos". */
    function documentos(lista) {
        ultimos = lista;
        if (plegada && !vistos) vistos = new Set(lista); // abrió la pantalla con la tabla ya minimizada
        mostrarNuevos();
    }

    aplicar();
    return { elemento: seccion, documentos, plegar };
}
