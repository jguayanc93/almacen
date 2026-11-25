// Pantallas maestro: Ventanilla, Almacén Principal y M&M (General / Local / Provincia).
//
// Tres tablas, igual que la versión actual: nuevos documentos, tablero de control (estado de los que
// aún tienen zonas pendientes) y checking. Se actualizan solas cuando el servidor avisa un cambio.
import { el, vaciar } from '../dom.js';
import { pedir, pedirConClave } from '../api.js';
import { socket } from '../socket.js';
import { toast } from '../ui/toast.js';
import { alCambiarConexion } from '../ui/conexion.js';
import { crearTabla } from '../componentes/tabla.js';
import { abrirDocumento } from '../ui/panelDocumento.js';
import { badgeEstado, chipsZonas, vistaRuta, vistaTipo, crearFiltro } from '../formato.js';

const RESPALDO_MS = 60000; // recarga de respaldo por si se pierde algún aviso
const ESPERA_AVISO_MS = 300; // agrupa avisos seguidos en una sola recarga

function botonDocumento(fila) {
    return el('button', {
        type: 'button',
        class: 'whitespace-nowrap font-mono font-semibold text-indigo-700 underline-offset-2 hover:underline',
        title: 'Ver detalle del documento',
        onclick: () => abrirDocumento(fila.documento),
    }, fila.documento);
}

function documentoYCliente(fila) {
    return el('div', { class: 'min-w-0' },
        botonDocumento(fila),
        fila.cliente ? el('div', { class: 'max-w-xs truncate text-xs text-slate-500', title: fila.cliente }, fila.cliente) : null,
    );
}

function tarjeta({ titulo, descripcion, contador, tabla }) {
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

export function montar(contenedor, { pantalla }) {
    const { almacen, salida } = pantalla.parametros;
    const esVentanilla = almacen === 'ventanilla';

    let datos = null;
    let filtro = null;
    let cargando = false;
    let otraVez = false;
    let espera = null;
    const enProceso = new Set();

    // ---------- Controles ----------
    const buscador = el('input', {
        type: 'search', id: 'buscar-maestro', class: 'campo', autocomplete: 'off',
        placeholder: 'Ej. F009-0605294 o nombre del cliente',
        oninput: () => { filtro = crearFiltro(buscador.value); pintar(); },
    });
    const botonActualizar = el('button', { type: 'button', class: 'btn-secundario', onclick: () => cargar() }, 'Actualizar');
    const marcaHora = el('p', { class: 'text-xs text-slate-500', 'aria-live': 'polite' });

    // ---------- Tablas ----------
    const contadores = { nuevos: el('span', { class: 'badge-gris' }), estados: el('span', { class: 'badge-gris' }), checking: el('span', { class: 'badge-gris' }) };

    const tablaNuevos = crearTabla({
        titulo: 'Nuevos documentos',
        vacio: 'No hay documentos programados.',
        columnas: [
            { titulo: 'Fecha', valor: (f) => el('div', { class: 'whitespace-nowrap' }, el('div', {}, f.fecha), el('div', { class: 'text-xs text-slate-500' }, f.hora)) },
            { titulo: 'Documento', valor: (f) => el('div', {}, vistaTipo(f.tipo), el('div', {}, botonDocumento(f))) },
            { titulo: 'Cliente', valor: (f) => f.cliente, clase: 'min-w-[12rem]' },
            { titulo: 'Zonas', valor: (f) => chipsZonas(f.zonas) },
            ...(esVentanilla ? [] : [{ titulo: 'Ruta', valor: (f) => vistaRuta(f.ruta) }]),
        ],
    });

    const tablaEstados = crearTabla({
        titulo: 'Tablero de control',
        vacio: 'No hay documentos con zonas pendientes.',
        columnas: [
            { titulo: 'Documento', valor: documentoYCliente },
            { titulo: 'Estado', valor: (f) => badgeEstado(f.estado) },
        ],
    });

    const tablaChecking = crearTabla({
        titulo: 'Checking',
        vacio: 'No hay documentos para checking.',
        columnas: [
            { titulo: 'Documento', valor: documentoYCliente },
            {
                titulo: 'Situación',
                valor: (f) => f.listo
                    ? el('span', { class: 'badge-verde' }, 'Listo para checking')
                    : el('span', { class: 'badge-gris', title: 'Aún hay zonas sin confirmar' }, 'Faltan zonas'),
            },
            { titulo: 'Acción', valor: botonChecking, clase: 'text-right' },
        ],
    });

    function botonChecking(fila) {
        if (!fila.listo) return null;
        const ocupado = enProceso.has(fila.documento);
        return el('button', {
            type: 'button', class: 'btn-primario btn-sm whitespace-nowrap', disabled: ocupado,
            onclick: () => hacerChecking(fila),
        }, ocupado ? 'Procesando…' : 'Hacer checking');
    }

    // ---------- Acciones ----------
    async function hacerChecking(fila) {
        if (enProceso.has(fila.documento)) return;
        enProceso.add(fila.documento);
        pintar();
        try {
            const r = await pedirConClave('maestro:checking', { documento: fila.documento }, {
                titulo: `Checking de ${fila.documento}`,
                descripcion: `${fila.cliente ? `${fila.cliente}. ` : ''}${esVentanilla
                    ? 'Al confirmar, el documento queda listo para entregarse por ventanilla.'
                    : 'Al confirmar, el documento pasa a Despacho.'}`,
            });
            toast.exito(r.aDespacho
                ? `${r.documento} pasó a Despacho. Checking registrado por ${r.usuario}.`
                : `Checking de ${r.documento} registrado por ${r.usuario}.`);
        } catch (e) {
            toast.error(e);
        } finally {
            enProceso.delete(fila.documento);
            await cargar({ silencioso: true });
        }
    }

    // ---------- Datos ----------
    function contar(contador, visibles, total) {
        contador.textContent = filtro ? `${visibles} de ${total}` : String(total);
        contador.className = filtro && visibles !== total ? 'badge-azul' : 'badge-gris';
    }

    function pintar() {
        if (!datos) return;
        const aplicar = (lista) => (filtro ? lista.filter(filtro) : lista);
        const vistas = { nuevos: aplicar(datos.nuevos), estados: aplicar(datos.estados), checking: aplicar(datos.checking) };
        tablaNuevos.actualizar(vistas.nuevos);
        tablaEstados.actualizar(vistas.estados);
        tablaChecking.actualizar(vistas.checking);
        for (const lista of ['nuevos', 'estados', 'checking']) contar(contadores[lista], vistas[lista].length, datos[lista].length);
    }

    async function cargar({ silencioso = false } = {}) {
        if (cargando) { otraVez = true; return; }
        cargando = true;
        botonActualizar.disabled = true;
        if (!datos) [tablaNuevos, tablaEstados, tablaChecking].forEach((t) => t.cargando());
        try {
            datos = await pedir('maestro:listar', { almacen, salida });
            pintar();
            marcaHora.className = 'text-xs text-slate-500';
            marcaHora.textContent = `Actualizado a las ${new Date(datos.generado).toLocaleTimeString('es-PE')}`;
        } catch (e) {
            if (!datos) {
                [tablaNuevos, tablaEstados, tablaChecking].forEach((t) => t.error(e.message));
            } else {
                // se mantiene lo último que se vio, avisando que puede estar desactualizado
                marcaHora.className = 'text-xs font-medium text-red-600';
                marcaHora.textContent = `No se pudo actualizar (${e.message}). Los datos pueden no estar al día.`;
                if (!silencioso) toast.error(e);
            }
        } finally {
            cargando = false;
            botonActualizar.disabled = false;
            if (otraVez) { otraVez = false; cargar({ silencioso: true }); }
        }
    }

    function alAvisarCambio() {
        clearTimeout(espera);
        espera = setTimeout(() => cargar({ silencioso: true }), ESPERA_AVISO_MS);
    }

    // ---------- Armado ----------
    vaciar(contenedor,
        el('div', { class: 'space-y-4' },
            el('div', { class: 'tarjeta flex flex-col gap-3 p-4 sm:flex-row sm:items-end' },
                el('div', { class: 'flex-1' },
                    el('label', { for: 'buscar-maestro', class: 'mb-1 block text-xs font-medium text-slate-600' }, 'Buscar por factura o cliente'),
                    buscador,
                ),
                el('div', { class: 'flex items-center justify-between gap-3 sm:justify-end' }, marcaHora, botonActualizar),
            ),
            tarjeta({
                titulo: 'Nuevos documentos', descripcion: 'Documentos programados que aún no pasan el checking.',
                contador: contadores.nuevos, tabla: tablaNuevos,
            }),
            el('div', { class: 'grid gap-4 xl:grid-cols-2' },
                tarjeta({
                    titulo: 'Tablero de control', descripcion: 'En qué paso está cada documento que todavía tiene zonas pendientes.',
                    contador: contadores.estados, tabla: tablaEstados,
                }),
                tarjeta({
                    titulo: 'Checking',
                    descripcion: esVentanilla
                        ? 'Con todas sus zonas confirmadas, el documento queda listo para entregarse por ventanilla.'
                        : 'Con todas sus zonas confirmadas, el checking pasa el documento a Despacho.',
                    contador: contadores.checking, tabla: tablaChecking,
                }),
            ),
        ),
    );

    socket.on('maestro:actualizado', alAvisarCambio);
    const respaldo = setInterval(() => cargar({ silencioso: true }), RESPALDO_MS);
    const dejarDeEscuchar = alCambiarConexion((estado) => { if (estado === 'conectado') alAvisarCambio(); });
    cargar();

    return () => {
        socket.off('maestro:actualizado', alAvisarCambio);
        clearInterval(respaldo);
        clearTimeout(espera);
        dejarDeEscuchar();
    };
}
