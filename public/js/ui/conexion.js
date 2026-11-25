// Indicador de conexión en la cabecera + aviso cuando se pierde la conexión.
import { socket } from '../socket.js';
import { pedir } from '../api.js';
import { el, vaciar } from '../dom.js';

export let estadoSistema = null;
const oyentes = new Set();

/** Permite a las vistas enterarse cuando cambia el estado (p.ej. para recargar al reconectar). */
export function alCambiarConexion(fn) {
    oyentes.add(fn);
    return () => oyentes.delete(fn);
}

export function iniciarIndicadorConexion(indicador, aviso) {
    function pintar(estado, texto, detalle = null) {
        const colores = {
            conectando: 'bg-slate-400 animate-pulse',
            conectado: 'bg-emerald-500',
            desconectado: 'bg-red-500 animate-pulse',
        };
        vaciar(indicador,
            el('span', { class: `h-2.5 w-2.5 rounded-full ${colores[estado]}`, 'aria-hidden': 'true' }),
            el('span', { class: 'hidden sm:inline' }, texto),
            detalle,
        );
        indicador.setAttribute('title', texto);
        aviso.hidden = estado !== 'desconectado';
        oyentes.forEach((fn) => fn(estado));
    }

    async function alConectar() {
        pintar('conectado', 'Conectado');
        try {
            estadoSistema = await pedir('sistema:estado');
            const entorno = estadoSistema.esProduccion
                ? el('span', { class: 'badge-verde' }, 'Producción')
                : el('span', { class: 'badge-ambar', title: `Base de datos: ${estadoSistema.baseDatos}` }, `Pruebas · ${estadoSistema.baseDatos}`);
            pintar('conectado', 'Conectado', entorno);
        } catch {
            pintar('conectado', 'Conectado (sin acceso a la base de datos)', el('span', { class: 'badge-rojo' }, 'BD no disponible'));
        }
    }

    pintar('conectando', 'Conectando…');
    socket.on('connect', alConectar);
    socket.on('disconnect', () => pintar('desconectado', 'Sin conexión'));
    socket.io.on('reconnect_attempt', () => pintar('desconectado', 'Reconectando…'));
    if (socket.connected) alConectar();
}
