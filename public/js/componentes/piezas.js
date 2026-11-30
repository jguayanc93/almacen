// Piezas comunes de las vistas de documentos (maestros y zonas).
import { el } from '../dom.js';
import { abrirDocumento } from '../ui/panelDocumento.js';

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
