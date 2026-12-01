// Pantallas de Opciones solo para administradores: Modificar despacho, Retirar documento, Rutas de clientes
// y Usuarios (en el menú llevan un candado). Buscar documento queda libre: es solo consulta.
//
// Al entrar se pide el número de trabajador y solo pasan los administradores (ADMINISTRADORES del .env).
// El acceso vale para esa pantalla mientras se trabaja en ella; se cierra (y hay que volver a ingresar) al:
//   - ir a otra pantalla, también a otra opción,
//   - cambiar de pestaña del navegador o cerrar la ventana,
//   - cortarse la conexión, o con el botón "Salir".
// Las acciones de la pantalla (guardar, retirar…) ya no piden clave: quedan a nombre de quien entró.
// Al cambiar de pestaña la pantalla solo se tapa: lo que se estaba escribiendo sigue ahí al volver a entrar.
//
// El servidor lo hace cumplir (requiereAccesoAdmin): sin acceso no responde ni las lecturas de la pantalla.
import { el, vaciar } from '../dom.js';
import { pedir, pedirConClave, ErrorApi, EVENTO_ACCESO_CERRADO } from '../api.js';
import { crearIcono } from '../menu.js';
import { cancelarClave } from './modalClave.js';
import { alCambiarConexion } from './conexion.js';
import { toast } from './toast.js';
import { recargarVistas } from '../componentes/sincronizacion.js';

/**
 * Monta `montar(destino)` (la vista real) recién cuando entra un administrador.
 * Devuelve la función de desmontaje para el router.
 */
export function montarConAcceso(contenedor, { pantalla, montar }) {
    let abierta = false;
    let pidiendo = false;
    let terminado = false;
    let desmontarVista = null; // la vista se monta una sola vez y se conserva tapada mientras está cerrada
    let sinConexion = false;

    // ---------- Pantalla cerrada ----------
    const mensaje = el('p', { role: 'alert', class: 'text-sm font-medium text-red-600', hidden: true });
    const bloqueo = el('section', { class: 'acceso-admin tarjeta mx-auto max-w-md space-y-3 p-6 text-center' },
        crearIcono('candado', 'mx-auto h-8 w-8 text-slate-400'),
        el('h2', { class: 'text-base font-semibold text-slate-900' }, `${pantalla.titulo}: solo administradores`),
        el('p', { class: 'text-sm text-slate-600' },
            'Ingrese su número de trabajador para entrar. El acceso se cierra al salir de esta pantalla o cambiar de pestaña.'),
        mensaje,
        el('button', { type: 'button', class: 'btn-primario', onclick: () => ingresar() }, 'Ingresar'),
    );

    // ---------- Pantalla abierta ----------
    const quien = el('span', { class: 'font-semibold' });
    const barra = el('div', {
        class: 'barra-admin flex flex-wrap items-center justify-between gap-2 rounded-lg border border-indigo-200 bg-indigo-50 px-4 py-2 text-sm text-indigo-900',
    },
        el('p', { class: 'flex items-center gap-2' },
            crearIcono('candado', 'h-4 w-4'),
            el('span', {}, 'Administrador: ', quien,
                el('span', { class: 'text-indigo-700' }, ' · el acceso se cierra al salir de esta pantalla'))),
        el('button', { type: 'button', class: 'btn-secundario btn-sm', onclick: () => cerrar() }, 'Salir'),
    );
    const destino = el('div');
    const abiertaEl = el('div', { class: 'space-y-4', hidden: true }, barra, destino);

    vaciar(contenedor, bloqueo, abiertaEl);

    function mostrar() {
        bloqueo.hidden = abierta;
        abiertaEl.hidden = !abierta;
    }

    function avisar(texto) {
        mensaje.textContent = texto ?? '';
        mensaje.hidden = !texto;
    }

    async function ingresar() {
        if (pidiendo || abierta || terminado) return;
        pidiendo = true;
        try {
            const r = await pedirConClave('opciones:entrar', { pantalla: pantalla.id }, {
                titulo: `Entrar a ${pantalla.titulo}`,
                descripcion: 'Solo administradores. Ingrese su número de trabajador.',
                reintentar: ['SOLO_ADMINISTRADORES'],
            });
            if (terminado || document.hidden) { // salió o cambió de pestaña mientras se confirmaba
                pedir('opciones:salir').catch(() => {});
                return;
            }
            abierta = true;
            quien.textContent = r.usuario;
            avisar(null);
            mostrar();
            if (desmontarVista) recargarVistas(); // vuelve con datos al día
            else desmontarVista = montar(destino) ?? (() => {});
        } catch (e) {
            if (!(e instanceof ErrorApi)) {
                console.error(e);
                toast.error('No se pudo abrir la pantalla.');
            } else if (e.codigo !== 'CANCELADO') {
                avisar(e.message);
            }
        } finally {
            pidiendo = false;
        }
    }

    /** Cierra el acceso: tapa la pantalla (sin desmontarla) y cierra formularios y confirmaciones abiertos. */
    function cerrar({ avisarServidor = true } = {}) {
        if (!abierta) return;
        abierta = false;
        if (avisarServidor) pedir('opciones:salir').catch(() => {});
        document.querySelectorAll('dialog[open]').forEach((d) => d.close());
        mostrar();
    }

    function alCambiarVisibilidad() {
        if (document.hidden) {
            if (pidiendo) cancelarClave();
            cerrar();
        } else if (!abierta && !sinConexion) {
            ingresar();
        }
    }

    // el servidor ya no reconoce el acceso (p.ej. se reinició): se vuelve a pedir
    function alCerrarseEnServidor() {
        if (!abierta) return;
        cerrar({ avisarServidor: false });
        avisar('El acceso se cerró. Vuelva a ingresar su número de trabajador.');
        if (!document.hidden) ingresar();
    }

    // la conexión nueva no tiene el acceso: se cierra al cortarse y se pide de nuevo al volver
    const dejarDeEscuchar = alCambiarConexion((estado) => {
        if (estado === 'desconectado') {
            sinConexion = true;
            if (pidiendo) cancelarClave();
            if (abierta) {
                cerrar({ avisarServidor: false });
                avisar('Se cortó la conexión: al volver, ingrese de nuevo su número de trabajador.');
            }
        } else if (estado === 'conectado' && sinConexion) {
            sinConexion = false;
            if (!document.hidden) ingresar();
        }
    });

    document.addEventListener('visibilitychange', alCambiarVisibilidad);
    window.addEventListener(EVENTO_ACCESO_CERRADO, alCerrarseEnServidor);
    if (!document.hidden) ingresar();

    return () => {
        terminado = true;
        document.removeEventListener('visibilitychange', alCambiarVisibilidad);
        window.removeEventListener(EVENTO_ACCESO_CERRADO, alCerrarseEnServidor);
        dejarDeEscuchar();
        if (pidiendo) cancelarClave();
        if (abierta) {
            abierta = false;
            pedir('opciones:salir').catch(() => {});
        }
        desmontarVista?.();
    };
}
