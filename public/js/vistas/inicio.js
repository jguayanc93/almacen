// Inicio: estado del sistema y accesos directos a las pantallas.
import { el, vaciar } from '../dom.js';
import { pedir } from '../api.js';
import { toast } from '../ui/toast.js';
import { estadoSistema, alCambiarConexion } from '../ui/conexion.js';
import { MENU, crearIcono } from '../menu.js';

function dato(etiqueta, valor) {
    return el('div', {},
        el('dt', { class: 'text-xs font-medium uppercase tracking-wide text-slate-500' }, etiqueta),
        el('dd', { class: 'mt-1 text-sm font-semibold text-slate-900' }, valor),
    );
}

/** Una tarjeta por grupo del menú (Almacén Principal, Despacho, …) con enlaces a sus pantallas. */
function accesos() {
    const grupos = MENU.filter((item) => item.id !== 'inicio').map((item) => ({
        titulo: item.titulo,
        icono: item.icono,
        pantallas: item.hijos ? item.hijos.filter((h) => !h.separador) : [item],
    }));
    return el('div', { class: 'grid gap-4 sm:grid-cols-2 xl:grid-cols-3' },
        grupos.map((g) => el('section', { class: 'tarjeta p-5' },
            el('h3', { class: 'mb-3 flex items-center gap-2 text-sm font-semibold text-slate-900' },
                el('span', { class: 'rounded-lg bg-indigo-50 p-1.5 text-indigo-700' }, crearIcono(g.icono, 'h-4 w-4')),
                g.titulo),
            el('ul', { class: 'flex flex-wrap gap-2' },
                g.pantallas.map((p) => el('li', {},
                    el('a', { href: p.ruta, class: 'btn-secundario btn-sm' }, p.titulo)))),
        )),
    );
}

export function montar(contenedor) {
    const datos = el('dl', { class: 'grid grid-cols-1 gap-4 sm:grid-cols-3' });
    const botonActualizar = el('button', { type: 'button', class: 'btn-secundario btn-sm' }, 'Actualizar');

    function pintarEstado(estado) {
        if (!estado) {
            vaciar(datos, dato('Base de datos', '—'), dato('Entorno', '—'), dato('Hora del servidor', '—'));
            return;
        }
        vaciar(datos,
            dato('Base de datos', estado.baseDatos),
            dato('Entorno', estado.esProduccion
                ? el('span', { class: 'badge-verde' }, 'Producción')
                : el('span', { class: 'badge-ambar' }, 'Pruebas')),
            dato('Hora del servidor', new Date(estado.horaServidor).toLocaleString('es-PE')),
        );
    }

    async function actualizar() {
        botonActualizar.disabled = true;
        try {
            pintarEstado(await pedir('sistema:estado'));
        } catch (e) {
            // sin conexión todavía (recién se abre la app): se actualiza sola al conectar, no es un error
            if (e.codigo !== 'SIN_CONEXION') toast.error(e);
        } finally {
            botonActualizar.disabled = false;
        }
    }
    botonActualizar.addEventListener('click', actualizar);

    contenedor.append(
        el('div', { class: 'space-y-6' },
            el('section', { class: 'tarjeta flex flex-col items-start gap-4 p-6 sm:flex-row sm:items-center' },
                el('img', { src: 'img/logo.png', alt: 'Compudiskett', class: 'h-12 w-auto' }),
                el('div', {},
                    el('h2', { class: 'text-xl font-semibold text-slate-900' }, 'Almacén'),
                    el('p', { class: 'mt-1 text-sm text-slate-600' },
                        'Programación, picking por zonas, checking y despacho. Las pantallas se actualizan solas en todos los equipos.'),
                ),
            ),
            el('section', {},
                el('h2', { class: 'mb-3 text-base font-semibold text-slate-900' }, 'Pantallas'),
                accesos(),
            ),
            el('section', { class: 'tarjeta p-6' },
                el('div', { class: 'mb-4 flex items-center justify-between' },
                    el('h2', { class: 'text-base font-semibold text-slate-900' }, 'Estado del sistema'),
                    botonActualizar,
                ),
                datos,
            ),
        ),
    );

    pintarEstado(estadoSistema);
    if (!estadoSistema) actualizar();

    // Al reconectar, refrescar el estado
    return alCambiarConexion((estado) => { if (estado === 'conectado') actualizar(); });
}
