// Diálogo con formulario (p.ej. registrar o editar un usuario). Los errores se muestran dentro del
// diálogo, sin cerrarlo, para corregir y volver a intentar.
//
// abrirFormulario({
//   titulo: 'Nuevo usuario',
//   campos: [campoTexto({ id: 'u-nombre', etiqueta: 'Nombre', name: 'nombre', required: true })],
//   textoConfirmar: 'Registrar',
//   alConfirmar: async (datos) => { ... },   // datos = { nombre: '...' }; lanzar un error lo muestra
// });
import { el } from '../dom.js';

export function abrirFormulario({ titulo, descripcion = null, campos, textoConfirmar = 'Guardar', peligro = false, alConfirmar }) {
    const error = el('p', { role: 'alert', class: 'hidden rounded-lg bg-red-50 px-3 py-2 text-sm font-medium text-red-700' });
    const confirmar = el('button', { type: 'submit', class: peligro ? 'btn-peligro' : 'btn-primario' }, textoConfirmar);
    const cancelar = el('button', { type: 'button', class: 'btn-secundario', onclick: () => dialogo.close() }, 'Cancelar');
    const idTitulo = `formulario-${Math.random().toString(36).slice(2, 8)}`;

    const formulario = el('form', { class: 'space-y-4 p-6' },
        el('h2', { id: idTitulo, class: 'text-lg font-semibold text-slate-900' }, titulo),
        descripcion ? el('p', { class: 'text-sm text-slate-600' }, descripcion) : null,
        ...campos,
        error,
        el('div', { class: 'flex justify-end gap-2 pt-2' }, cancelar, confirmar),
    );
    const dialogo = el('dialog', {
        class: 'w-[min(94vw,28rem)] rounded-xl p-0 shadow-xl backdrop:bg-slate-900/50', 'aria-labelledby': idTitulo,
    }, formulario);

    formulario.addEventListener('submit', async (e) => {
        e.preventDefault();
        error.classList.add('hidden');
        confirmar.disabled = true;
        cancelar.disabled = true;
        try {
            await alConfirmar(Object.fromEntries(new FormData(formulario)), formulario);
            dialogo.close();
        } catch (err) {
            if (err?.codigo !== 'CANCELADO') {
                error.textContent = err?.message ?? 'Ocurrió un error.';
                error.classList.remove('hidden');
            }
        } finally {
            confirmar.disabled = false;
            cancelar.disabled = false;
        }
    });

    document.body.append(dialogo);
    dialogo.addEventListener('close', () => dialogo.remove());
    dialogo.showModal();
    formulario.querySelector('input:not([readonly]), textarea, select')?.focus();
    return dialogo;
}

/** Pregunta de confirmación (reemplaza window.confirm). Devuelve una promesa con true o false. */
export function confirmar({ titulo, descripcion = null, textoConfirmar = 'Confirmar', peligro = false }) {
    return new Promise((resolve) => {
        let aceptado = false;
        const dialogo = abrirFormulario({
            titulo, descripcion, campos: [], textoConfirmar, peligro,
            alConfirmar: async () => { aceptado = true; },
        });
        dialogo.addEventListener('close', () => resolve(aceptado), { once: true });
    });
}

/** Campo de texto con etiqueta y ayuda opcional. */
export function campoTexto({ id, etiqueta, ayuda = null, ...atributos }) {
    const idAyuda = ayuda ? `${id}-ayuda` : null;
    return el('div', {},
        el('label', { for: id, class: 'block text-sm font-medium text-slate-700' }, etiqueta),
        el('input', { id, class: 'campo mt-1', autocomplete: 'off', 'aria-describedby': idAyuda, ...atributos }),
        ayuda ? el('p', { id: idAyuda, class: 'mt-1 text-xs text-slate-500' }, ayuda) : null,
    );
}
