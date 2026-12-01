// Sincronización de una vista con el servidor (maestros y zonas).
//
// No hay botón "Actualizar": la vista recarga sola cuando el servidor avisa un cambio
// (de esta u otras ventanas, o de la versión actual), con una recarga de respaldo cada minuto,
// reintentos automáticos si una recarga falla y recarga al reconectar.
//
// const sync = crearSincronizacion({
//     obtener: () => pedir('zona:listar', { zona }),
//     alRecibir: (datos) => pintar(datos),
//     alFallarSinDatos: (e) => tablas.forEach((t) => t.error(...)),
// });
// barra.append(sync.indicador); sync.cargar(); ... return sync.detener;
import { el, vaciar } from '../dom.js';
import { socket } from '../socket.js';
import { alCambiarConexion } from '../ui/conexion.js';

const EVENTO_CAMBIO = 'documentos:actualizado';
const RESPALDO_MS = 60000;
const REINTENTO_MS = 10000;
const ESPERA_AVISO_MS = 300; // agrupa avisos seguidos en una sola recarga
const activas = new Set();

/** Recarga ya las vistas abiertas (p.ej. al volver a entrar a una pantalla de administrador). */
export function recargarVistas() {
    activas.forEach((avisar) => avisar());
}

export function crearSincronizacion({ obtener, alRecibir, alFallarSinDatos }) {
    let hayDatos = false;
    let cargando = false;
    let otraVez = false;
    let espera = null;
    let reintento = null;
    let detenido = false;

    const indicador = el('p', { class: 'flex items-center gap-2 whitespace-nowrap text-xs text-slate-500 sm:pb-2.5', role: 'status' });

    function mostrar(estado, detalle = '') {
        const punto = { sincronizando: 'bg-slate-400 animate-pulse', ok: 'bg-emerald-500', error: 'bg-red-500 animate-pulse' }[estado];
        const texto = {
            sincronizando: 'Sincronizando…',
            ok: `Sincronizado · ${detalle}`,
            error: 'Sin conexión con los datos, reintentando…',
        }[estado];
        vaciar(indicador,
            el('span', { class: `h-2 w-2 shrink-0 rounded-full ${punto}`, 'aria-hidden': 'true' }),
            el('span', { class: estado === 'error' ? 'font-medium text-red-600' : null }, texto),
        );
        indicador.title = estado === 'error' ? detalle : '';
    }

    async function cargar() {
        if (detenido) return;
        if (cargando) { otraVez = true; return; }
        cargando = true;
        clearTimeout(reintento);
        if (!hayDatos) mostrar('sincronizando');
        try {
            const datos = await obtener();
            hayDatos = true;
            alRecibir(datos);
            mostrar('ok', new Date(datos?.generado ?? Date.now()).toLocaleTimeString('es-PE'));
        } catch (e) {
            if (e.codigo === 'SIN_CONEXION' && !hayDatos && !socket.connected) {
                // la app recién abre y el socket aún no conecta: se carga sola al conectar (no es un error)
                mostrar('sincronizando');
            } else {
                // se mantiene lo último que se vio y se reintenta solo hasta que vuelva
                if (!hayDatos) alFallarSinDatos?.(e);
                mostrar('error', e.message);
            }
            if (!detenido) reintento = setTimeout(cargar, REINTENTO_MS);
        } finally {
            cargando = false;
            if (otraVez && !detenido) { otraVez = false; cargar(); }
        }
    }

    function alAvisarCambio() {
        clearTimeout(espera);
        espera = setTimeout(cargar, ESPERA_AVISO_MS);
    }

    socket.on(EVENTO_CAMBIO, alAvisarCambio);
    activas.add(alAvisarCambio);
    const respaldo = setInterval(cargar, RESPALDO_MS);
    const dejarDeEscuchar = alCambiarConexion((estado) => { if (estado === 'conectado') alAvisarCambio(); });

    function detener() {
        detenido = true;
        socket.off(EVENTO_CAMBIO, alAvisarCambio);
        activas.delete(alAvisarCambio);
        clearInterval(respaldo);
        clearTimeout(espera);
        clearTimeout(reintento);
        dejarDeEscuchar();
    }

    return { indicador, cargar, detener };
}

/** Buscador con etiqueta (filtra en el navegador mientras se escribe). */
export function crearBuscador({ id, etiqueta = 'Buscar por factura o cliente', alCambiar }) {
    const campo = el('input', {
        type: 'search', id, class: 'campo', autocomplete: 'off',
        placeholder: 'Ej. F009-0605294 o nombre del cliente',
        oninput: () => alCambiar(campo.value),
    });
    return el('div', { class: 'flex-1' },
        el('label', { for: id, class: 'mb-1 block text-xs font-medium text-slate-600' }, etiqueta),
        campo,
    );
}

/** Barra superior de las vistas: buscador + indicador de sincronización. */
export function barraVista(buscador, indicador) {
    return el('div', { class: 'barra-vista tarjeta flex flex-col gap-3 p-4 sm:flex-row sm:items-end' }, buscador, indicador);
}
