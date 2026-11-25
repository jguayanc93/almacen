// Avisos breves (reemplazan alert()).
//   toast.exito('Documento impreso'); toast.error(e); toast.info('...')
import { el } from '../dom.js';
import { crearIcono } from '../menu.js';

const ESTILOS = {
    exito: 'border-emerald-200 bg-emerald-50 text-emerald-900',
    error: 'border-red-200 bg-red-50 text-red-900',
    info: 'border-slate-200 bg-white text-slate-800',
};

function contenedor() {
    let c = document.getElementById('toasts');
    if (!c) {
        c = el('div', {
            id: 'toasts', 'aria-live': 'polite',
            class: 'pointer-events-none fixed inset-x-4 bottom-4 z-50 flex flex-col items-end gap-2 sm:left-auto sm:w-96',
        });
        document.body.append(c);
    }
    return c;
}

function mostrar(tipo, mensaje, duracion) {
    const aviso = el('div', {
        role: tipo === 'error' ? 'alert' : 'status',
        class: `pointer-events-auto flex w-full items-start gap-3 rounded-lg border px-4 py-3 text-sm shadow-lg ${ESTILOS[tipo]}`,
    },
        el('p', { class: 'flex-1' }, mensaje),
        el('button', {
            type: 'button', class: 'rounded p-0.5 opacity-60 hover:opacity-100', 'aria-label': 'Cerrar aviso',
            onclick: () => aviso.remove(),
        }, crearIcono('cerrar', 'h-4 w-4')),
    );
    contenedor().append(aviso);
    setTimeout(() => aviso.remove(), duracion);
}

export const toast = {
    exito: (mensaje) => mostrar('exito', mensaje, 4000),
    info: (mensaje) => mostrar('info', mensaje, 4000),
    /** Acepta un texto o un error (ErrorApi). Ignora las acciones canceladas por el operario. */
    error: (e) => {
        if (e?.codigo === 'CANCELADO') return;
        mostrar('error', typeof e === 'string' ? e : (e?.message ?? 'Ocurrió un error.'), 7000);
    },
};
