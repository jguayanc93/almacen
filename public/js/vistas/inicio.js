// Inicio: estado del sistema y avance de la versión nueva.
import { el, vaciar } from '../dom.js';
import { pedir } from '../api.js';
import { toast } from '../ui/toast.js';
import { estadoSistema, alCambiarConexion } from '../ui/conexion.js';
import { crearTabla } from '../componentes/tabla.js';

function dato(etiqueta, valor) {
    return el('div', {},
        el('dt', { class: 'text-xs font-medium uppercase tracking-wide text-slate-500' }, etiqueta),
        el('dd', { class: 'mt-1 text-sm font-semibold text-slate-900' }, valor),
    );
}

export function montar(contenedor, { pantallas }) {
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
            toast.error(e);
        } finally {
            botonActualizar.disabled = false;
        }
    }
    botonActualizar.addEventListener('click', actualizar);

    const tabla = crearTabla({
        titulo: 'Pantallas de la versión nueva',
        columnas: [
            { titulo: 'Pantalla', valor: (p) => p.tituloCompleto },
            {
                titulo: 'Estado',
                valor: (p) => p.modulo
                    ? el('span', { class: 'badge-verde' }, 'Disponible')
                    : el('span', { class: 'badge-gris' }, 'Próximamente'),
            },
            { titulo: 'Etapa del plan', valor: (p) => (p.etapa ? `Etapa ${p.etapa}` : '—'), clase: 'text-slate-500' },
        ],
    });
    tabla.actualizar(pantallas.filter((p) => p.id !== 'inicio'));

    contenedor.append(
        el('div', { class: 'space-y-6' },
            el('section', { class: 'tarjeta flex flex-col items-start gap-4 p-6 sm:flex-row sm:items-center' },
                el('img', { src: 'img/logo.png', alt: 'Compudiskett', class: 'h-12 w-auto' }),
                el('div', {},
                    el('h2', { class: 'text-xl font-semibold text-slate-900' }, 'Bienvenido a la versión nueva del almacén'),
                    el('p', { class: 'mt-1 text-sm text-slate-600' },
                        'Las pantallas se irán habilitando por etapas. Las que aún no están disponibles se siguen usando en la versión actual.'),
                ),
            ),
            el('section', { class: 'tarjeta p-6' },
                el('div', { class: 'mb-4 flex items-center justify-between' },
                    el('h2', { class: 'text-base font-semibold text-slate-900' }, 'Estado del sistema'),
                    botonActualizar,
                ),
                datos,
            ),
            el('section', { class: 'tarjeta overflow-hidden' },
                el('h2', { class: 'border-b border-slate-200 px-6 py-4 text-base font-semibold text-slate-900' }, 'Avance de la versión nueva'),
                tabla.elemento,
            ),
        ),
    );

    pintarEstado(estadoSistema);
    if (!estadoSistema) actualizar();

    // Al reconectar, refrescar el estado
    return alCambiarConexion((estado) => { if (estado === 'conectado') actualizar(); });
}
