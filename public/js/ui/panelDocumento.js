// Panel lateral con el detalle de un documento (reemplaza el flotante de la versión actual).
//   abrirDocumento('F009-0605294')
import { el, vaciar } from '../dom.js';
import { pedir } from '../api.js';
import { crearIcono, enlaces } from '../menu.js';
import { crearTabla } from '../componentes/tabla.js';
import { badgeEstado, chipsZonas, vistaRuta, vistaTipo } from '../formato.js';

let abierto = null;

function dato(etiqueta, valor, { ancho = false } = {}) {
    const vacio = valor === null || valor === undefined || valor === '';
    return el('div', { class: ancho ? 'col-span-2' : null },
        el('dt', { class: 'text-xs font-medium text-slate-500' }, etiqueta),
        el('dd', { class: `mt-0.5 text-sm ${vacio ? 'text-slate-400' : 'text-slate-900'}` }, vacio ? '—' : valor),
    );
}

function seccion(titulo, ...contenido) {
    return el('section', { class: 'space-y-3' },
        el('h3', { class: 'text-xs font-semibold uppercase tracking-wider text-slate-500' }, titulo),
        ...contenido,
    );
}

function contenido(d) {
    const situacion = d.conChecking
        ? el('span', { class: 'badge-verde' }, 'Checking registrado')
        : d.listoParaChecking ? el('span', { class: 'badge-azul' }, 'Listo para checking') : null;

    const articulos = crearTabla({
        titulo: 'Artículos del documento',
        vacio: 'El documento no tiene artículos.',
        columnas: [
            { titulo: 'Descripción', valor: (i) => i.descripcion },
            { titulo: 'Cant.', valor: (i) => Number(i.cantidad).toLocaleString('es-PE'), clase: 'text-right tabular-nums' },
        ],
    });
    articulos.actualizar(d.items);

    return el('div', { class: 'space-y-6' },
        el('div', { class: 'space-y-2' },
            el('p', { class: 'text-base font-semibold text-slate-900' }, d.cliente),
            el('div', { class: 'flex flex-wrap items-center gap-2' }, vistaTipo(d.tipo), badgeEstado(d.estado), situacion),
            el('a', { href: enlaces.documento(d.documento), class: 'inline-block text-sm font-semibold text-indigo-700 hover:underline' },
                'Ver recorrido completo →'),
        ),
        seccion('Programación',
            el('dl', { class: 'grid grid-cols-2 gap-4' },
                dato('Fecha', [d.fecha, d.hora].filter(Boolean).join(' · ')),
                dato('Despacho', d.despacho),
                dato('Almacén', d.almacen),
                dato('Zonas', chipsZonas(d.zonas)),
                d.ruta ? dato('Ruta', vistaRuta(d.ruta, { documento: d.retirado ? null : d.documento })) : null,
                dato('Ejecutivo', d.ejecutivo),
            ),
        ),
        seccion('Destino',
            el('dl', { class: 'grid grid-cols-2 gap-4' },
                dato('Dirección', d.destino, { ancho: true }),
                dato('Departamento', d.departamento),
                dato('Provincia', d.provincia),
                dato('Transportista', d.transportista, { ancho: true }),
                dato('Observación', d.observacion, { ancho: true }),
            ),
        ),
        seccion(`Artículos (${d.items.length})`,
            el('div', { class: 'overflow-hidden rounded-lg border border-slate-200' }, articulos.elemento),
        ),
    );
}

export function abrirDocumento(documento) {
    abierto?.close();

    const cuerpo = el('div', { class: 'flex-1 overflow-y-auto px-6 py-5' },
        el('p', { class: 'animate-pulse text-sm text-slate-400' }, 'Cargando…'));

    const dialogo = el('dialog', { class: 'panel-lateral', 'aria-labelledby': 'panel-documento-titulo' },
        el('div', { class: 'flex h-full flex-col' },
            el('header', { class: 'flex items-start gap-3 border-b border-slate-200 px-6 py-4' },
                el('div', { class: 'min-w-0 flex-1' },
                    el('p', { class: 'text-xs font-medium text-slate-500' }, 'Documento'),
                    el('h2', { id: 'panel-documento-titulo', class: 'font-mono text-lg font-semibold text-slate-900' }, documento),
                ),
                el('button', {
                    type: 'button', class: 'rounded-lg p-2 text-slate-500 hover:bg-slate-100', 'aria-label': 'Cerrar detalle',
                    onclick: () => dialogo.close(),
                }, crearIcono('cerrar')),
            ),
            cuerpo,
        ),
    );

    document.body.append(dialogo);
    abierto = dialogo;
    // al ir a otra pantalla (p.ej. "Ver recorrido completo" o "Asignar ruta") el panel se cierra
    const cerrarAlNavegar = () => dialogo.close();
    window.addEventListener('hashchange', cerrarAlNavegar);
    dialogo.addEventListener('close', () => {
        window.removeEventListener('hashchange', cerrarAlNavegar);
        dialogo.remove();
        if (abierto === dialogo) abierto = null;
    });
    // clic fuera del panel (sobre el fondo oscuro) lo cierra
    dialogo.addEventListener('click', (e) => { if (e.target === dialogo) dialogo.close(); });
    dialogo.showModal();

    pedir('documento:detalle', { documento })
        .then((d) => { if (dialogo.open) vaciar(cuerpo, contenido(d)); })
        .catch((e) => { if (dialogo.open) vaciar(cuerpo, el('p', { role: 'alert', class: 'text-sm text-red-600' }, e.message)); });
}
