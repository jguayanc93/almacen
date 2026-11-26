// Rutas de clientes (reemplaza "Crear ruta"): cada dirección de un cliente lleva su ruta (zona, p.ej. NORTE)
// y su referencia (lugar, p.ej. LINCE). Despacho Local agrupa los documentos por esa ruta.
//
// Ver y buscar: todos. Guardar: clave de un administrador. Se guardan varias direcciones a la vez.
// Atajo desde Despacho Local / maestros: #/opciones/rutas-clientes?documento=F009-... abre el cliente con
// la dirección de esa factura resaltada. Se sincroniza sola, sin pisar lo que se está escribiendo.
import { el, vaciar } from '../dom.js';
import { pedir, pedirConClave } from '../api.js';
import { toast } from '../ui/toast.js';
import { crearTabla } from '../componentes/tabla.js';
import { crearSincronizacion } from '../componentes/sincronizacion.js';
import { confirmar } from '../ui/formulario.js';

const ESPERA_BUSQUEDA_MS = 350;
const normalizar = (texto) => String(texto ?? '').replace(/\s+/g, ' ').trim().toUpperCase();

function cabeceraTarjeta(titulo, descripcion = null, extra = null) {
    return el('header', { class: 'flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 px-4 py-3 sm:px-5' },
        el('div', { class: 'min-w-0' },
            el('h2', { class: 'text-base font-semibold text-slate-900' }, titulo),
            descripcion ? el('p', { class: 'text-xs text-slate-500' }, descripcion) : null,
        ),
        extra,
    );
}

export function montar(contenedor, { pantalla, consulta }) {
    let cliente = null; // { codcli, nombre, direcciones, factura }
    let pendiente = null; // datos nuevos que llegaron mientras había cambios sin guardar
    let soloSinRuta = false;
    let sync = null;
    let espera = null;
    const ediciones = new Map(); // dirid -> { zona, referencia }

    // ---------- Sugerencias (zonas y referencias ya usadas) ----------
    const listaZonas = el('datalist', { id: 'rutas-zonas' });
    const listaReferencias = el('datalist', { id: 'rutas-referencias' });
    async function cargarSugerencias() {
        try {
            const s = await pedir('rutas:sugerencias');
            vaciar(listaZonas, s.zonas.map((v) => el('option', { value: v })));
            vaciar(listaReferencias, s.referencias.map((v) => el('option', { value: v })));
        } catch { /* sin sugerencias igual se puede escribir */ }
    }

    // ---------- Búsqueda de clientes ----------
    const campo = el('input', {
        type: 'search', id: 'rutas-buscar', class: 'campo', autocomplete: 'off', maxlength: 60,
        placeholder: 'Ej. HIRAOKA o C02531',
        oninput: () => { clearTimeout(espera); espera = setTimeout(buscar, ESPERA_BUSQUEDA_MS); },
        onkeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); clearTimeout(espera); buscar(); } },
    });
    const tablaClientes = crearTabla({
        titulo: 'Clientes encontrados',
        vacio: 'No se encontraron clientes con ese nombre o código.',
        columnas: [
            {
                titulo: 'Cliente',
                valor: (c) => el('button', {
                    type: 'button', class: 'text-left font-semibold text-indigo-700 underline-offset-2 hover:underline',
                    onclick: () => abrirCliente({ codcli: c.codcli }),
                }, c.nombre),
                clase: 'min-w-[14rem]',
            },
            { titulo: 'Código', valor: (c) => el('span', { class: 'font-mono' }, c.codcli) },
            { titulo: 'Direcciones', valor: (c) => String(c.direcciones), clase: 'text-right tabular-nums' },
            {
                titulo: 'Rutas',
                valor: (c) => (c.sinRuta
                    ? el('span', { class: 'badge-ambar' }, `${c.sinRuta} sin ruta`)
                    : el('span', { class: 'badge-verde' }, 'Completas')),
            },
        ],
    });
    const notaClientes = el('p', { class: 'hidden border-t border-slate-100 px-4 py-2 text-xs text-slate-500' },
        'Hay más clientes con ese nombre: escriba más para acotar.');
    const seccionClientes = el('section', { class: 'tarjeta overflow-hidden', hidden: true },
        cabeceraTarjeta('Clientes'), tablaClientes.elemento, notaClientes);

    async function buscar() {
        const texto = campo.value.trim();
        if (texto.length < 2) {
            seccionClientes.hidden = true;
            return;
        }
        seccionClientes.hidden = false;
        tablaClientes.cargando('Buscando…');
        try {
            const r = await pedir('rutas:clientes', { texto });
            if (campo.value.trim() !== texto) return; // ya escribió otra cosa
            tablaClientes.actualizar(r.clientes);
            notaClientes.classList.toggle('hidden', !r.hayMas);
        } catch (e) {
            tablaClientes.error(e.message);
        }
    }

    // ---------- Direcciones del cliente ----------
    const seccionCliente = el('div', { class: 'space-y-4' });
    const marcada = () => cliente?.factura?.ruta?.dirid ?? null;

    const valorActual = (d, campoRuta) => ediciones.get(d.dirid)?.[campoRuta] ?? d[campoRuta];

    function editar(d, campoRuta, valor) {
        const nuevo = { zona: valorActual(d, 'zona'), referencia: valorActual(d, 'referencia'), [campoRuta]: valor };
        if (normalizar(nuevo.zona) === d.zona && normalizar(nuevo.referencia) === d.referencia) ediciones.delete(d.dirid);
        else ediciones.set(d.dirid, nuevo);
        actualizarBarra();
        const estado = document.getElementById(`ruta-estado-${d.dirid}`);
        if (estado) vaciar(estado, estadoFila(d));
    }

    function estadoFila(d) {
        if (ediciones.has(d.dirid)) return el('span', { class: 'badge-azul' }, 'Sin guardar');
        if (!d.zona && !d.referencia) return el('span', { class: 'badge-ambar' }, 'Sin ruta');
        return el('span', { class: 'badge-verde' }, 'Con ruta');
    }

    const entrada = (d, campoRuta, atributos) => el('input', {
        class: 'campo min-w-[9rem] uppercase', autocomplete: 'off', value: valorActual(d, campoRuta),
        'aria-label': `${campoRuta === 'zona' ? 'Ruta' : 'Referencia'} de ${d.direccion}`,
        oninput: (e) => editar(d, campoRuta, e.target.value),
        ...atributos,
    });

    const tablaDirecciones = crearTabla({
        titulo: 'Direcciones del cliente',
        vacio: 'Sin direcciones para mostrar.',
        claseFila: (d) => (d.dirid === marcada() ? 'bg-amber-50' : null),
        columnas: [
            {
                titulo: 'Dirección',
                valor: (d) => el('div', { class: 'min-w-[14rem] max-w-md' },
                    d.unica
                        ? el('div', { class: 'font-medium text-slate-900' }, 'Dirección única', el('span', { class: 'block text-xs font-normal text-slate-500' }, 'Vale para todas las facturas del cliente'))
                        : el('div', { class: 'text-slate-900' }, d.direccion),
                    d.dirid === marcada() ? el('span', { class: 'badge-ambar mt-1' }, 'Dirección de la factura') : null,
                ),
            },
            { titulo: 'Ruta (zona)', valor: (d) => entrada(d, 'zona', { list: 'rutas-zonas', maxlength: 50, placeholder: 'Ej. NORTE' }) },
            { titulo: 'Referencia', valor: (d) => entrada(d, 'referencia', { list: 'rutas-referencias', maxlength: 250, placeholder: 'Ej. LINCE' }) },
            { titulo: 'Estado', valor: (d) => el('span', { id: `ruta-estado-${d.dirid}` }, estadoFila(d)) },
        ],
    });

    const contadorCambios = el('p', { class: 'text-sm text-slate-600', 'aria-live': 'polite' });
    const botonDescartar = el('button', { type: 'button', class: 'btn-secundario', onclick: descartar }, 'Descartar');
    const botonGuardar = el('button', { type: 'button', class: 'btn-primario', onclick: guardar }, 'Guardar cambios');
    const avisoPendiente = el('p', { class: 'hidden text-xs text-amber-700' },
        'Otro equipo cambió las rutas de este cliente: se mostrarán al guardar o descartar.');
    const barra = el('div', { class: 'flex flex-col gap-3 border-t border-slate-200 bg-slate-50 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5' },
        el('div', {}, contadorCambios, avisoPendiente),
        el('div', { class: 'flex gap-2' }, botonDescartar, botonGuardar));

    function actualizarBarra() {
        const n = ediciones.size;
        contadorCambios.textContent = n ? `${n} dirección(es) con cambios sin guardar.` : 'Sin cambios.';
        botonGuardar.disabled = n === 0;
        botonDescartar.disabled = n === 0;
    }

    function pintarDirecciones() {
        const visibles = soloSinRuta ? cliente.direcciones.filter((d) => (!d.zona && !d.referencia) || ediciones.has(d.dirid)) : cliente.direcciones;
        tablaDirecciones.actualizar(visibles);
    }

    function avisoFactura(f) {
        if (!f) return null;
        const ruta = f.ruta;
        const situacion = f.ventanilla
            ? 'Es de Ventanilla: se entrega en mostrador y no usa ruta.'
            : ruta?.asignada ? `Ya tiene ruta: ${ruta.zona}${ruta.referencia ? ` · ${ruta.referencia}` : ''}.`
                : ruta?.dirid ? 'Su dirección está resaltada abajo: asígnele la ruta y guarde.'
                    : `${ruta?.motivo ?? 'No se encontró su dirección.'} Si el cliente tiene una sola dirección "única", asígnele la ruta a esa.`;
        return el('div', { class: 'rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900' },
            el('p', { class: 'font-semibold' }, `Factura ${f.documento}`),
            el('p', {}, `Entrega en: ${f.direccion || '—'}`),
            el('p', { class: 'mt-1' }, situacion),
        );
    }

    function pintarCliente() {
        const filtro = el('label', { class: 'flex items-center gap-2 text-sm text-slate-700' },
            el('input', {
                type: 'checkbox', checked: soloSinRuta, class: 'h-4 w-4 rounded border-slate-300',
                onchange: (e) => { soloSinRuta = e.target.checked; pintarDirecciones(); },
            }), 'Solo direcciones sin ruta');
        const sinRuta = cliente.direcciones.filter((d) => !d.zona && !d.referencia).length;
        vaciar(seccionCliente,
            avisoFactura(cliente.factura),
            el('section', { class: 'tarjeta overflow-hidden' },
                cabeceraTarjeta(cliente.nombre || cliente.codcli,
                    `${cliente.codcli} · ${cliente.direcciones.length} dirección(es) · ${sinRuta} sin ruta`,
                    el('div', { class: 'flex flex-col items-end gap-2' }, sync.indicador, filtro)),
                cliente.direcciones.length
                    ? tablaDirecciones.elemento
                    : el('p', { class: 'px-4 py-6 text-sm text-slate-500 sm:px-5' },
                        'Este cliente no tiene direcciones registradas en rutas. Las direcciones se cargan aparte; aquí solo se asigna la ruta.'),
                cliente.direcciones.length ? barra : null,
            ),
        );
        pintarDirecciones();
        actualizarBarra();
    }

    async function abrirCliente({ codcli = null, documento = null }) {
        if (ediciones.size && !await confirmar({
            titulo: 'Cambios sin guardar',
            descripcion: `Hay ${ediciones.size} dirección(es) con cambios sin guardar. ¿Descartarlos y abrir otro cliente?`,
            textoConfirmar: 'Descartar y abrir', peligro: true,
        })) return;
        ediciones.clear();
        pendiente = null;
        avisoPendiente.classList.add('hidden');
        sync?.detener();
        cliente = null;
        const parametro = documento ? `documento=${encodeURIComponent(documento)}` : `cliente=${encodeURIComponent(codcli)}`;
        history.replaceState(null, '', `${pantalla.ruta}?${parametro}`);
        vaciar(seccionCliente, el('p', { class: 'tarjeta animate-pulse p-6 text-sm text-slate-400' }, 'Cargando direcciones…'));
        let primera = true;
        sync = crearSincronizacion({
            obtener: () => pedir('rutas:direcciones', documento ? { documento } : { codcli }),
            alRecibir: (datos) => {
                // con cambios sin guardar no se pisa lo escrito: lo nuevo se muestra al guardar o descartar
                if (cliente && ediciones.size) {
                    pendiente = datos;
                    avisoPendiente.classList.remove('hidden');
                    return;
                }
                cliente = datos;
                pintarCliente();
                if (primera) {
                    primera = false;
                    seccionCliente.querySelector('tr.bg-amber-50')?.scrollIntoView({ block: 'center' });
                }
            },
            alFallarSinDatos: (e) => {
                if (['NO_ENCONTRADO', 'CLIENTE_INVALIDO', 'SIN_CLIENTE', 'DOCUMENTO_INVALIDO'].includes(e.codigo)) sync.detener();
                vaciar(seccionCliente, el('p', { role: 'alert', class: 'tarjeta p-6 text-sm text-red-600' }, e.message));
            },
        });
        sync.cargar();
    }

    function aplicarPendiente() {
        avisoPendiente.classList.add('hidden');
        if (pendiente) {
            cliente = pendiente;
            pendiente = null;
        }
        pintarCliente();
    }

    function descartar() {
        ediciones.clear();
        aplicarPendiente();
    }

    async function guardar() {
        if (!ediciones.size) return;
        const cambios = [...ediciones].map(([dirid, v]) => ({ dirid, zona: v.zona, referencia: v.referencia }));
        botonGuardar.disabled = true;
        try {
            const r = await pedirConClave('rutas:guardar', { codcli: cliente.codcli, cambios }, {
                titulo: 'Guardar rutas',
                descripcion: `${cambios.length} dirección(es) de ${cliente.nombre}. Ingrese la clave de un administrador.`,
            });
            toast.exito(r.guardadas ? `Rutas guardadas (${r.guardadas}). Despacho se reagrupa solo.` : 'No había cambios que guardar.');
            ediciones.clear();
            pendiente = null;
            avisoPendiente.classList.add('hidden');
            await sync.cargar();
            cargarSugerencias();
        } catch (e) {
            toast.error(e);
        } finally {
            actualizarBarra();
        }
    }

    // ---------- Armado ----------
    vaciar(contenedor,
        el('div', { class: 'space-y-4' },
            listaZonas, listaReferencias,
            el('div', { class: 'tarjeta space-y-3 p-4' },
                el('p', { class: 'text-sm text-slate-600' },
                    'Asigne a cada dirección su ruta (p.ej. NORTE) y una referencia del lugar (p.ej. LINCE). '
                    + 'Despacho Local agrupa los documentos por ruta. Guardar pide la clave de un administrador.'),
                el('div', {},
                    el('label', { for: campo.id, class: 'mb-1 block text-xs font-medium text-slate-600' }, 'Buscar cliente por nombre o código'),
                    campo),
            ),
            seccionClientes,
            seccionCliente,
        ),
    );

    cargarSugerencias();
    const documento = consulta?.get('documento');
    const codcli = consulta?.get('cliente');
    if (documento) abrirCliente({ documento: documento.trim().toUpperCase() });
    else if (codcli) abrirCliente({ codcli: codcli.trim().toUpperCase() });
    else campo.focus();

    return () => { clearTimeout(espera); sync?.detener(); };
}
