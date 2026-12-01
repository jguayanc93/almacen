// Buscar documento (seguimiento), Modificar despacho y Retirar documento: la misma vista.
//
// Se busca por número o cliente (documentos de cualquier fecha) y se ve el recorrido completo:
// quién y cuándo hizo cada paso. "Buscar documento" es libre y solo consulta: las acciones de
// administrador (cambiar la salida, retirar una factura anulada) son enlaces a "Modificar despacho" y
// "Retirar documento", que piden la clave al entrar (ver ui/accesoAdmin.js) y muestran solo esa acción;
// ahí ya no se vuelve a pedir: la acción queda a nombre de quien entró.
// Se sincroniza sola mientras el documento está abierto.
import { el, vaciar } from '../dom.js';
import { pedir } from '../api.js';
import { enlaces } from '../menu.js';
import { confirmar } from '../ui/formulario.js';
import { toast } from '../ui/toast.js';
import { crearTabla } from '../componentes/tabla.js';
import { crearSincronizacion } from '../componentes/sincronizacion.js';
import { badgeEstado, chipsZonas, vistaRuta, vistaTipo } from '../formato.js';

const SALIDAS = [
    { id: 'V', nombre: 'Ventanilla', ayuda: 'Se entrega en mostrador' },
    { id: 'L', nombre: 'Local', ayuda: 'Reparto en Lima, por ruta' },
    { id: 'P', nombre: 'Provincia', ayuda: 'Sale por transportista' },
];
const NOMBRE_SALIDA = Object.fromEntries(SALIDAS.map((s) => [s.id, s.nombre]));

const AYUDA = {
    null: 'Busque por número de documento o por cliente para ver todo su recorrido: quién y cuándo hizo cada paso.',
    salida: 'Para cuando el vendedor envió la factura con otra salida (p.ej. Local y era Ventanilla). '
        + 'Busque el documento y elija la nueva salida. Solo administradores, hasta antes de embalar.',
    retirar: 'Para facturas anuladas por el cliente o el vendedor después de programadas. El documento desaparece '
        + 'de todas las pantallas y ya no se trabaja. Solo administradores; no se puede deshacer.',
};

// ---------- Piezas ----------

function cabeceraTarjeta(titulo, descripcion = null, extra = null) {
    return el('header', { class: 'flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 px-4 py-3 sm:px-5' },
        el('div', {},
            el('h2', { class: 'text-base font-semibold text-slate-900' }, titulo),
            descripcion ? el('p', { class: 'text-xs text-slate-500' }, descripcion) : null,
        ),
        extra,
    );
}

function dato(etiqueta, valor, { ancho = false } = {}) {
    const vacio = valor === null || valor === undefined || valor === '';
    return el('div', { class: ancho ? 'sm:col-span-2' : null },
        el('dt', { class: 'text-xs font-medium text-slate-500' }, etiqueta),
        el('dd', { class: `mt-0.5 text-sm ${vacio ? 'text-slate-400' : 'text-slate-900'}` }, vacio ? '—' : valor),
    );
}

const fechaLocal = (iso) => (iso ? new Date(iso).toLocaleString('es-PE', { dateStyle: 'short', timeStyle: 'short' }) : '');

/** Recuerda lo escrito en los formularios (motivo, confirmación) al volver a pintar por una sincronización. */
function capturar(contenedor) {
    const activo = document.activeElement;
    return {
        valores: [...contenedor.querySelectorAll('[data-recordar]')].map((c) => ({ id: c.id, value: c.value, checked: c.checked, open: c.open })),
        foco: contenedor.contains(activo) && activo.id ? { id: activo.id, inicio: activo.selectionStart, fin: activo.selectionEnd } : null,
    };
}

function restaurar(contenedor, { valores, foco }) {
    for (const v of valores) {
        const c = contenedor.querySelector(`#${CSS.escape(v.id)}`);
        if (!c || c.disabled) continue;
        if (c.tagName === 'DETAILS') { c.open = v.open; continue; }
        if (c.type === 'radio' || c.type === 'checkbox') c.checked = v.checked;
        else c.value = v.value;
        c.dispatchEvent(new Event('input'));
    }
    const c = foco && contenedor.querySelector(`#${CSS.escape(foco.id)}`);
    if (c) {
        c.focus();
        try { c.setSelectionRange(foco.inicio, foco.fin); } catch { /* no es campo de texto */ }
    }
}

// ---------- Vista ----------

export function montar(contenedor, { pantalla, consulta }) {
    const accion = pantalla.parametros?.accion ?? null;
    let sync = null;
    let datos = null;
    let hayResultados = false;

    // ---------- Búsqueda ----------
    const campoBusqueda = el('input', {
        type: 'search', id: 'buscar-documento-campo', name: 'texto', class: 'campo', autocomplete: 'off',
        placeholder: 'Ej. F009-0605364, 0605364 o nombre del cliente', required: true, minlength: 3, maxlength: 60,
    });
    const botonBuscar = el('button', { type: 'submit', class: 'btn-primario' }, 'Buscar');
    const formBusqueda = el('form', { role: 'search', class: 'tarjeta space-y-3 p-4', onsubmit: (e) => { e.preventDefault(); buscar(); } },
        el('p', { class: 'text-sm text-slate-600' }, AYUDA[accion]),
        el('div', { class: 'flex flex-col gap-3 sm:flex-row sm:items-end' },
            el('div', { class: 'flex-1' },
                el('label', { for: campoBusqueda.id, class: 'mb-1 block text-xs font-medium text-slate-600' }, 'Número de documento o cliente'),
                campoBusqueda),
            botonBuscar),
    );

    const tablaResultados = crearTabla({
        titulo: 'Resultados de la búsqueda',
        vacio: 'No se encontraron documentos con ese número o cliente.',
        columnas: [
            {
                titulo: 'Documento',
                valor: (f) => el('div', {}, vistaTipo(f.tipo), el('div', {},
                    el('button', {
                        type: 'button', class: 'whitespace-nowrap font-mono font-semibold text-indigo-700 underline-offset-2 hover:underline',
                        onclick: () => abrir(f.documento),
                    }, f.documento))),
            },
            { titulo: 'Cliente', valor: (f) => f.cliente, clase: 'min-w-[12rem]' },
            { titulo: 'Programado', valor: (f) => el('div', { class: 'whitespace-nowrap' }, el('div', {}, f.fecha), el('div', { class: 'text-xs text-slate-500' }, f.hora)) },
            { titulo: 'Salida', valor: (f) => el('div', { class: 'whitespace-nowrap' }, el('div', {}, f.salida), el('div', { class: 'text-xs text-slate-500' }, f.almacen)) },
            { titulo: 'Estado', valor: (f) => (f.retirado ? el('span', { class: 'badge-rojo' }, 'Retirado') : badgeEstado(f.estado)) },
        ],
    });
    const notaResultados = el('p', { class: 'hidden border-t border-slate-100 px-4 py-2 text-xs text-slate-500' },
        'Se muestran los 30 más recientes. Escriba más del número o del cliente para acotar.');
    const seccionResultados = el('section', { class: 'tarjeta overflow-hidden', hidden: true },
        cabeceraTarjeta('Resultados', 'Elija un documento para ver su recorrido.'), tablaResultados.elemento, notaResultados);

    const volver = el('button', {
        type: 'button', class: 'text-sm font-semibold text-indigo-700 hover:underline', hidden: true,
        onclick: () => { seccionResultados.hidden = false; volver.hidden = true; seccionResultados.scrollIntoView({ block: 'start' }); },
    }, '← Volver a los resultados');

    const detalle = el('div', { class: 'space-y-4' });

    async function buscar() {
        const texto = campoBusqueda.value.trim();
        if (texto.length < 3) {
            campoBusqueda.reportValidity();
            return;
        }
        botonBuscar.disabled = true;
        seccionResultados.hidden = false;
        volver.hidden = true;
        tablaResultados.cargando('Buscando…');
        try {
            const r = await pedir('documento:buscar', { texto });
            hayResultados = true;
            tablaResultados.actualizar(r.resultados);
            notaResultados.classList.toggle('hidden', !r.hayMas);
            // un solo resultado exacto: se abre directo
            if (r.resultados.length === 1) abrir(r.resultados[0].documento);
        } catch (e) {
            tablaResultados.error(e.message);
        } finally {
            botonBuscar.disabled = false;
        }
    }

    // ---------- Documento abierto ----------
    function abrir(documento) {
        history.replaceState(null, '', `${pantalla.ruta}?doc=${encodeURIComponent(documento)}`);
        seccionResultados.hidden = true;
        volver.hidden = !hayResultados;
        sync?.detener();
        datos = null;
        vaciar(detalle, el('p', { class: 'tarjeta animate-pulse p-6 text-sm text-slate-400' }, `Cargando ${documento}…`));
        sync = crearSincronizacion({
            obtener: () => pedir('documento:seguimiento', { documento }),
            alRecibir: (d) => { datos = d; pintar(); },
            alFallarSinDatos: (e) => {
                if (['NO_ENCONTRADO', 'DOCUMENTO_INVALIDO'].includes(e.codigo)) sync.detener();
                vaciar(detalle, el('p', { role: 'alert', class: 'tarjeta p-6 text-sm text-red-600' }, e.message));
            },
        });
        sync.cargar();
    }

    function pintar() {
        const recordado = capturar(detalle);
        const d = datos;
        vaciar(detalle,
            d.retiro ? avisoRetiro(d) : null,
            el('div', { class: 'grid gap-4 lg:grid-cols-3' },
                el('div', { class: 'space-y-4 lg:col-span-2' }, tarjetaDocumento(d), tarjetaRecorrido(d), tarjetaArticulos(d)),
                el('div', { class: 'space-y-4' },
                    accion === null ? tarjetaAccionesAdmin(d) : null,
                    accion === 'salida' ? tarjetaCambiarSalida(d) : null,
                    accion === 'retirar' ? tarjetaRetirar(d) : null,
                    d.historial.length ? tarjetaHistorial(d) : null,
                ),
            ),
        );
        restaurar(detalle, recordado);
    }

    function avisoRetiro(d) {
        const { por, fecha, motivo } = d.retiro;
        return el('div', { role: 'status', class: 'rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900' },
            el('p', { class: 'font-semibold' }, `Documento retirado${por ? ` por ${por}` : ''}${fecha ? ` · ${fechaLocal(fecha)}` : ''}`),
            motivo ? el('p', {}, `Motivo: ${motivo}`) : null,
            el('p', { class: 'mt-1 text-xs text-red-800' }, 'Ya no aparece en ninguna pantalla de la versión nueva ni se puede trabajar.'),
        );
    }

    function tarjetaDocumento(d) {
        const salida = d.salida ? NOMBRE_SALIDA[d.salida] : d.despacho;
        return el('section', { class: 'tarjeta overflow-hidden' },
            el('header', { class: 'flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 px-4 py-3 sm:px-5' },
                el('div', { class: 'min-w-0 space-y-1' },
                    el('div', { class: 'flex flex-wrap items-center gap-2' },
                        el('h2', { class: 'font-mono text-lg font-semibold text-slate-900' }, d.documento),
                        vistaTipo(d.tipo), badgeEstado(d.estado)),
                    el('p', { class: 'text-sm text-slate-700' }, d.cliente),
                ),
                sync.indicador,
            ),
            el('dl', { class: 'grid grid-cols-1 gap-4 px-4 py-4 sm:grid-cols-2 sm:px-5' },
                dato('Salida', `${salida} · ${d.almacen}`),
                dato('Zonas', chipsZonas(d.zonas)),
                d.salida === 'L' ? dato('Ruta', vistaRuta(d.ruta, { documento: d.retirado ? null : d.documento })) : null,
                d.salida === 'P' ? dato('Transportista', d.transportista) : null,
                d.salida === 'P' ? dato('Destino', [d.departamento, d.provincia].filter(Boolean).join(' · ')) : null,
                dato('Dirección de entrega', d.destino, { ancho: true }),
                dato('Ejecutivo', d.ejecutivo),
                dato('Guía de remisión (ERP)', d.guia
                    ? el('span', {}, el('span', { class: 'font-mono' }, d.guia.guia), ` · ${d.guia.fecha}${d.guia.chofer ? ` · ${d.guia.chofer}` : ''}`)
                    : null),
                d.observacion ? dato('Observación de la factura', d.observacion, { ancho: true }) : null,
            ),
        );
    }

    function tarjetaRecorrido(d) {
        const total = d.pasos.length;
        return el('section', { class: 'tarjeta overflow-hidden' },
            cabeceraTarjeta('Recorrido', 'Quién y cuándo hizo cada paso.'),
            el('ol', { class: 'px-4 py-4 sm:px-5' }, d.pasos.map((p, i) => paso(p, i, total))),
        );
    }

    function paso(p, i, total) {
        const estado = p.hecho ? 'hecho' : p.parcial ? 'parcial' : 'pendiente';
        const estilo = { hecho: 'bg-emerald-500 text-white', parcial: 'bg-amber-400 text-white', pendiente: 'bg-slate-200 text-slate-600' }[estado];
        const texto = { hecho: 'hecho', parcial: 'en curso', pendiente: 'pendiente' }[estado];
        const detalleTexto = [p.cuando, p.por ? `por ${p.por}` : null].filter(Boolean).join(' · ');
        return el('li', { class: 'relative flex gap-3 pb-5 last:pb-0' },
            i < total - 1 ? el('span', { class: 'absolute left-3.5 top-8 bottom-0 -ml-px w-0.5 bg-slate-200', 'aria-hidden': 'true' }) : null,
            el('span', { class: `relative flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold ${estilo}`, 'aria-hidden': 'true' },
                estado === 'hecho' ? '✓' : estado === 'parcial' ? '…' : String(i + 1)),
            el('div', { class: 'min-w-0 flex-1 pt-0.5' },
                el('p', { class: `text-sm font-semibold ${estado === 'pendiente' ? 'text-slate-500' : 'text-slate-900'}` },
                    p.titulo, el('span', { class: 'sr-only' }, ` (${texto})`)),
                el('p', { class: 'text-xs text-slate-500' }, detalleTexto || (estado === 'pendiente' ? 'Pendiente' : estado === 'parcial' ? 'En curso' : '')),
                p.zonas?.length && (p.parcial || p.hecho)
                    ? el('ul', { class: 'mt-2 space-y-1' }, p.zonas.map((z) => el('li', { class: 'flex flex-wrap items-center gap-2 text-xs' },
                        el('span', { class: 'font-medium text-slate-700' }, z.zona),
                        el('span', { class: z.hecho ? 'badge-verde' : z.estado === 'En picking' ? 'badge-ambar' : 'badge-gris' }, z.estado),
                        z.por ? el('span', { class: 'text-slate-500' }, `por ${z.por}`) : null)))
                    : null,
            ),
        );
    }

    function tarjetaArticulos(d) {
        const tabla = crearTabla({
            titulo: 'Artículos del documento',
            vacio: 'El documento no tiene artículos.',
            columnas: [
                { titulo: 'Descripción', valor: (i) => i.descripcion },
                { titulo: 'Cant.', valor: (i) => Number(i.cantidad).toLocaleString('es-PE'), clase: 'text-right tabular-nums' },
            ],
        });
        tabla.actualizar(d.items);
        return el('details', { class: 'tarjeta overflow-hidden', id: 'detalle-articulos', 'data-recordar': true },
            el('summary', { class: 'cursor-pointer px-4 py-3 text-base font-semibold text-slate-900 sm:px-5' }, `Artículos (${d.items.length})`),
            el('div', { class: 'border-t border-slate-200' }, tabla.elemento),
        );
    }

    function tarjetaHistorial(d) {
        return el('section', { class: 'tarjeta overflow-hidden' },
            cabeceraTarjeta('Acciones de administración'),
            el('ul', { class: 'divide-y divide-slate-100' }, d.historial.slice().reverse().map((h) => el('li', { class: 'px-4 py-3 text-sm sm:px-5' },
                el('p', { class: 'text-slate-900' }, h.detalle),
                el('p', { class: 'text-xs text-slate-500' }, `${fechaLocal(h.fecha)} · ${h.usuario}`),
            ))),
        );
    }

    // ---------- Acciones de administrador ----------

    /** Buscar documento (libre): enlaces a las pantallas de administrador con este documento abierto. */
    function tarjetaAccionesAdmin(d) {
        const enlace = (href, texto, ayuda) => el('li', {},
            el('a', { href, class: 'font-semibold text-indigo-700 hover:underline' }, texto),
            el('p', { class: 'text-xs text-slate-500' }, ayuda));
        const lista = [
            d.puede.cambiarSalida ? enlace(enlaces.modificarDespacho(d.documento), 'Cambiar salida →', 'Si el vendedor envió la factura con otra salida.') : null,
            d.puede.retirar ? enlace(enlaces.retirarDocumento(d.documento), 'Retirar documento →', 'Factura anulada por el cliente o el vendedor.') : null,
        ].filter(Boolean);
        if (!lista.length) return null;
        return el('section', { class: 'tarjeta overflow-hidden' },
            cabeceraTarjeta('Acciones de administrador', 'Piden el número de trabajador de un administrador al entrar.'),
            el('ul', { class: 'space-y-3 px-4 py-4 text-sm sm:px-5' }, lista));
    }

    function tarjetaCambiarSalida(d) {
        const titulo = 'Cambiar salida';
        if (!d.puede.cambiarSalida) {
            return el('section', { class: 'tarjeta overflow-hidden' }, cabeceraTarjeta(titulo),
                el('p', { class: 'px-4 py-4 text-sm text-slate-500 sm:px-5' }, d.retirado
                    ? 'El documento fue retirado: ya no se cambia su salida.'
                    : 'El documento ya fue embalado: ya no se puede cambiar su salida.'));
        }
        const opciones = SALIDAS.map((s) => {
            const actual = s.id === d.salida;
            return el('label', {
                class: `flex items-start gap-3 rounded-lg border px-3 py-2 ${actual ? 'border-slate-200 bg-slate-50 text-slate-400' : 'cursor-pointer border-slate-300 hover:bg-slate-50 has-[:checked]:border-indigo-500 has-[:checked]:bg-indigo-50'}`,
            },
                el('input', {
                    type: 'radio', name: 'salida-nueva', value: s.id, id: `salida-${s.id}`, class: 'mt-1', disabled: actual,
                    'data-recordar': true, required: true,
                }),
                el('span', {},
                    el('span', { class: 'block text-sm font-medium' }, s.nombre, actual ? ' (actual)' : ''),
                    el('span', { class: 'block text-xs text-slate-500' }, s.ayuda)),
            );
        });
        const motivo = el('textarea', {
            id: 'salida-motivo', class: 'campo mt-1', rows: 2, required: true, minlength: 5, maxlength: 200, 'data-recordar': true,
            placeholder: 'Ej. El vendedor la envió como Local; el cliente la recoge en tienda.',
        });
        const boton = el('button', { type: 'submit', class: 'btn-primario w-full' }, 'Cambiar salida');
        const formulario = el('form', {
            class: 'space-y-3 px-4 py-4 sm:px-5',
            onsubmit: async (e) => {
                e.preventDefault();
                const nueva = formulario.querySelector('input[name="salida-nueva"]:checked')?.value;
                if (!nueva || !formulario.reportValidity()) return;
                if (!await confirmar({
                    titulo: `Cambiar salida de ${d.documento}`,
                    descripcion: `De ${NOMBRE_SALIDA[d.salida] ?? d.despacho} a ${NOMBRE_SALIDA[nueva]}.`,
                    textoConfirmar: 'Cambiar salida',
                })) return;
                boton.disabled = true;
                try {
                    const r = await pedir('documento:cambiarSalida', { documento: d.documento, salida: nueva, motivo: motivo.value });
                    toast.exito(`${r.documento} ahora es de ${NOMBRE_SALIDA[r.a]}.`);
                    formulario.reset();
                    await sync.cargar();
                } catch (err) {
                    toast.error(err);
                } finally {
                    boton.disabled = false;
                }
            },
        },
            el('fieldset', { class: 'space-y-2' },
                el('legend', { class: 'mb-2 text-sm font-medium text-slate-700' }, 'Nueva salida'),
                ...opciones),
            el('label', { for: motivo.id, class: 'block text-sm font-medium text-slate-700' }, 'Motivo', motivo),
            boton,
            el('p', { class: 'text-xs text-slate-500' }, 'Solo administradores. Cambia la salida en el almacén; no modifica la factura en el ERP.'),
        );
        return el('section', { class: 'tarjeta overflow-hidden' }, cabeceraTarjeta(titulo, 'Si el vendedor envió la factura con otra salida.'), formulario);
    }

    function tarjetaRetirar(d) {
        if (!d.puede.retirar) return null; // ya retirado: lo dice el aviso de arriba
        const motivo = el('textarea', {
            id: 'retiro-motivo', class: 'campo mt-1', rows: 2, required: true, minlength: 5, maxlength: 200, 'data-recordar': true,
            placeholder: 'Ej. Factura anulada a pedido del cliente.',
        });
        const confirmacion = el('input', {
            id: 'retiro-confirmacion', class: 'campo mt-1 font-mono uppercase', autocomplete: 'off', required: true, 'data-recordar': true,
            placeholder: d.documento,
            oninput: () => { boton.disabled = confirmacion.value.trim().toUpperCase() !== d.documento; },
        });
        const boton = el('button', { type: 'submit', class: 'btn-peligro w-full', disabled: true }, 'Retirar documento');
        const formulario = el('form', {
            class: 'space-y-3 px-4 py-4 sm:px-5',
            onsubmit: async (e) => {
                e.preventDefault();
                if (!formulario.reportValidity()) return;
                boton.disabled = true;
                try {
                    await pedir('documento:retirar', { documento: d.documento, motivo: motivo.value, confirmacion: confirmacion.value });
                    toast.exito(`${d.documento} fue retirado.`);
                    formulario.reset();
                    await sync.cargar();
                } catch (err) {
                    toast.error(err);
                    boton.disabled = confirmacion.value.trim().toUpperCase() !== d.documento;
                }
            },
        },
            el('label', { for: motivo.id, class: 'block text-sm font-medium text-slate-700' }, 'Motivo', motivo),
            el('label', { for: confirmacion.id, class: 'block text-sm font-medium text-slate-700' },
                'Para confirmar, escriba el número del documento', confirmacion),
            boton,
            el('p', { class: 'text-xs text-slate-500' }, 'Solo administradores. No se borra nada: queda como RETIRADO y no se puede deshacer.'),
        );
        return el('section', { class: 'tarjeta overflow-hidden border-red-200' },
            cabeceraTarjeta('Retirar documento', 'Factura anulada por el cliente o el vendedor.'), formulario);
    }

    // ---------- Armado ----------
    vaciar(contenedor, el('div', { class: 'space-y-4' }, formBusqueda, seccionResultados, volver, detalle));

    const inicial = consulta?.get('doc');
    if (inicial) {
        campoBusqueda.value = inicial;
        abrir(inicial.trim().toUpperCase());
    } else {
        campoBusqueda.focus();
    }
    return () => sync?.detener();
}
