// Pantalla aún no migrada: orienta al operario a la versión actual.
import { el } from '../dom.js';

export function montar(contenedor, { pantalla }) {
    contenedor.append(
        el('section', { class: 'tarjeta mx-auto max-w-xl p-8 text-center' },
            el('h2', { class: 'text-lg font-semibold text-slate-900' },
                `«${pantalla.tituloCompleto}» aún no está disponible en la versión nueva`),
            el('p', { class: 'mt-2 text-sm text-slate-600' },
                'Mientras tanto, siga usándola en la versión actual. Ambas versiones trabajan sobre los mismos datos.'),
            el('div', { class: 'mt-6 flex flex-wrap justify-center gap-3' },
                el('a', { href: '/', target: '_blank', rel: 'noopener', class: 'btn-primario' }, 'Abrir versión actual'),
                el('a', { href: '#/inicio', class: 'btn-secundario' }, 'Volver al inicio'),
            ),
        ),
    );
}
