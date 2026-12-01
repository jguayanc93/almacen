// Modal para que el operario ingrese su número de trabajador (reemplaza window.prompt).
// Devuelve una promesa con la clave, o null si se cancela.
import { el } from '../dom.js';

let abierto = null;

/** Cierra el modal si está abierto (cuenta como cancelado). */
export function cancelarClave() {
    abierto?.close('');
}

export function pedirClave({ titulo = 'Confirmar acción', descripcion = '', error = null } = {}) {
    if (abierto) abierto.close('');

    const campo = el('input', {
        type: 'password', name: 'clave', id: 'modal-clave-campo', class: 'campo mt-1 text-base tracking-widest',
        autocomplete: 'off', required: true, 'aria-describedby': error ? 'modal-clave-error' : null,
        'aria-invalid': error ? 'true' : null,
    });
    const dialogo = el('dialog', {
        class: 'w-[min(92vw,24rem)] rounded-xl p-0 shadow-xl backdrop:bg-slate-900/50',
        'aria-labelledby': 'modal-clave-titulo',
    },
        el('form', { method: 'dialog', class: 'space-y-4 p-6' },
            el('h2', { id: 'modal-clave-titulo', class: 'text-lg font-semibold text-slate-900' }, titulo),
            descripcion ? el('p', { class: 'text-sm text-slate-600' }, descripcion) : null,
            el('label', { for: 'modal-clave-campo', class: 'block text-sm font-medium text-slate-700' },
                'Número de trabajador', campo),
            error ? el('p', { id: 'modal-clave-error', role: 'alert', class: 'text-sm font-medium text-red-600' }, error) : null,
            el('div', { class: 'flex justify-end gap-2 pt-2' },
                el('button', { type: 'button', class: 'btn-secundario', value: '', onclick: () => dialogo.close('') }, 'Cancelar'),
                el('button', { type: 'submit', class: 'btn-primario', value: 'ok' }, 'Confirmar'),
            ),
        ),
    );

    document.body.append(dialogo);
    abierto = dialogo;

    return new Promise((resolve) => {
        dialogo.addEventListener('close', () => {
            const clave = dialogo.returnValue === 'ok' ? campo.value.trim() : '';
            dialogo.remove();
            if (abierto === dialogo) abierto = null;
            resolve(clave || null);
        }, { once: true });
        dialogo.showModal();
        campo.focus();
    });
}
