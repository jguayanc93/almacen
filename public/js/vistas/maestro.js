// Pantallas maestro: Ventanilla, Almacén Principal y M&M (General / Local / Provincia).
//
// Tres tablas, igual que la versión actual: nuevos documentos, tablero de control (estado de los que
// aún tienen zonas pendientes) y checking. No hay botón "Actualizar": la pantalla se sincroniza sola
// cuando el servidor avisa un cambio (de esta u otras ventanas, o de la versión actual), con una
// recarga de respaldo cada minuto y reintentos automáticos si una recarga falla.
import { el, vaciar } from '../dom.js';
import { pedir, pedirConClave } from '../api.js';
import { socket } from '../socket.js';
import { toast } from '../ui/toast.js';
import { alCambiarConexion } from '../ui/conexion.js';
import { crearTabla } from '../componentes/tabla.js';
import { abrirDocumento } from '../ui/panelDocumento.js';
import { badgeEstado, chipsZonas, vistaRuta, vistaTipo, crearFiltro } from '../formato.js';

const RESPALDO_MS = 60000; // recarga de respaldo por si se pierde algún aviso
const REINTENTO_MS = 10000; // si una recarga falla, se reintenta sola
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
    let reintento = null;
    const enProceso = new Set();

    // ---------- Controles ----------
    const buscador = el('input', {
        type: 'search', id: 'buscar-maestro', class: 'campo', autocomplete: 'off',
        placeholder: 'Ej. F009-0605294 o nombre del cliente',
        oninput: () => { filtro = crearFiltro(buscador.value); pintar(); },
    });
    const sincronia = el('p', { class: 'flex items-center gap-2 whitespace-nowrap text-xs text-slate-500 sm:pb-2.5', role: 'status' });

    function mostrarSincronia(estado, detalle = '') {
        const punto = { sincronizando: 'bg-slate-400 animate-pulse', ok: 'bg-emerald-500', error: 'bg-red-500 animate-pulse' }[estado];
        const texto = {
            sincronizando: 'Sincronizando…',
            ok: `Sincronizado · ${detalle}`,
            error: 'Sin conexión con los datos, reintentando…',
        }[estado];
        vaciar(sincronia,
            el('span', { class: `h-2 w-2 shrink-0 rounded-full ${punto}`, 'aria-hidden': 'true' }),
            el('span', { class: estado === 'error' ? 'font-medium text-red-600' : null }, texto),
        );
        sincronia.title = estado === 'error' ? detalle : '';
    }

    // ---------- Tablas ----------
    const contador = () => el('span', { class: 'badge-gris hidden' }); // se muestra al llegar los datos
    const contadores = { nuevos: contador(), estados: contador(), checking: contador() };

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
            await cargar();
        }
    }

    // ---------- Datos ----------
    function contar(insignia, visibles, total) {
        insignia.textContent = filtro ? `${visibles} de ${total}` : String(total);
        insignia.className = filtro && visibles !== total ? 'badge-azul' : 'badge-gris';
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

    async function cargar() {
        if (cargando) { otraVez = true; return; }
        cargando = true;
        clearTimeout(reintento);
        if (!datos) {
            [tablaNuevos, tablaEstados, tablaChecking].forEach((t) => t.cargando());
            mostrarSincronia('sincronizando');
        }
        try {
            datos = await pedir('maestro:listar', { almacen, salida });
            pintar();
            mostrarSincronia('ok', new Date(datos.generado).toLocaleTimeString('es-PE'));
        } catch (e) {
            // se mantiene lo último que se vio y se reintenta solo hasta que vuelva
            if (!datos) {
                [tablaNuevos, tablaEstados, tablaChecking].forEach((t) => t.error(`No se pudo cargar (${e.message}). Reintentando…`));
            }
            mostrarSincronia('error', e.message);
            reintento = setTimeout(cargar, REINTENTO_MS);
        } finally {
            cargando = false;
            if (otraVez) { otraVez = false; cargar(); }
        }
    }

    function alAvisarCambio() {
        clearTimeout(espera);
        espera = setTimeout(cargar, ESPERA_AVISO_MS);
    }

    // ---------- Armado ----------
    vaciar(contenedor,
        el('div', { class: 'space-y-4' },
            el('div', { class: 'tarjeta flex flex-col gap-3 p-4 sm:flex-row sm:items-end' },
                el('div', { class: 'flex-1' },
                    el('label', { for: 'buscar-maestro', class: 'mb-1 block text-xs font-medium text-slate-600' }, 'Buscar por factura o cliente'),
                    buscador,
                ),
                sincronia,
            ),
            tarjeta({
                titulo: 'Nuevos documentos', descripcion: 'Documentos programados que aún no pasan el checking.',
                contador: contadores.nuevos, tabla: tablaNuevos,
            }),
            el('div', { class: 'grid gap-4 2xl:grid-cols-2' },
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
    const respaldo = setInterval(cargar, RESPALDO_MS);
    const dejarDeEscuchar = alCambiarConexion((estado) => { if (estado === 'conectado') alAvisarCambio(); });
    cargar();

    return () => {
        socket.off('maestro:actualizado', alAvisarCambio);
        clearInterval(respaldo);
        clearTimeout(espera);
        clearTimeout(reintento);
        dejarDeEscuchar();
    };
}
