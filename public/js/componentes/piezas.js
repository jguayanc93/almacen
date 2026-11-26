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

/** Documento con el cliente debajo, en letra pequeña. */
export function documentoYCliente(fila) {
    return el('div', { class: 'min-w-0' },
        botonDocumento(fila),
        fila.cliente ? el('div', { class: 'max-w-xs truncate text-xs text-slate-500', title: fila.cliente }, fila.cliente) : null,
    );
}

/** Contador de la cabecera de una tarjeta; oculto hasta que llegan los datos. */
export function crearContador() {
    return el('span', { class: 'badge-gris hidden' });
}

/** "7" o, con filtro, "2 de 7" resaltado. */
export function actualizarContador(contador, visibles, total, conFiltro) {
    contador.textContent = conFiltro ? `${visibles} de ${total}` : String(total);
    contador.className = conFiltro && visibles !== total ? 'badge-azul' : 'badge-gris';
}

/** Tarjeta con título, descripción, contador y la tabla. */
export function tarjeta({ titulo, descripcion, contador, tabla }) {
    return el('section', { class: 'tarjeta overflow-hidden' },
        el('header', { class: 'flex items-start justify-between gap-3 border-b border-slate-200 px-4 py-3 sm:px-5' },
            el('div', {},
                el('h2', { class: 'text-base font-semibold text-slate-900' }, titulo),
                el('p', { class: 'text-xs text-slate-500' }, descripcion),
            ),
            contador,
        ),
        tabla.elemento,
    );
}
