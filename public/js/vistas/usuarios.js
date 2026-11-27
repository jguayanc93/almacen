// Usuarios de almacén: ver, registrar, modificar y eliminar.
//
// La clave (número de trabajador) es la firma de cada operario: no se muestra y no puede repetirse.
// El usuario no se cambia porque es lo que queda en el historial de los documentos.
// Ver: todos. Registrar, modificar y eliminar: clave de un administrador. Se sincroniza sola.
import { el, vaciar } from '../dom.js';
import { pedir, pedirConClave } from '../api.js';
import { toast } from '../ui/toast.js';
import { crearTabla } from '../componentes/tabla.js';
import { crearSincronizacion, crearBuscador, barraVista } from '../componentes/sincronizacion.js';
import { crearContador, actualizarContador, tarjeta } from '../componentes/piezas.js';
import { abrirFormulario, campoTexto } from '../ui/formulario.js';

const sinTildes = (texto) => String(texto ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

const AYUDA_CLAVE = 'Número de trabajador con el que firma sus acciones: de 4 a 50 caracteres, sin espacios. No puede repetirse.';

function camposClave({ requerida }) {
    return [
        campoTexto({
            id: 'usuario-clave', name: 'claveNueva', type: 'password', etiqueta: requerida ? 'Clave' : 'Nueva clave (opcional)',
            ayuda: requerida ? AYUDA_CLAVE : 'Déjela vacía para mantener la clave actual.',
            required: requerida, minlength: 4, maxlength: 50, autocomplete: 'new-password',
        }),
        campoTexto({
            id: 'usuario-clave2', name: 'claveRepetida', type: 'password', etiqueta: 'Repita la clave',
            required: requerida, minlength: 4, maxlength: 50, autocomplete: 'new-password',
        }),
    ];
}

function verificarClaves(datos) {
    if ((datos.claveNueva || datos.claveRepetida) && datos.claveNueva !== datos.claveRepetida) {
        throw new Error('Las dos claves no coinciden.');
    }
    if (/\s/.test(datos.claveNueva ?? '')) throw new Error('La clave no puede tener espacios.');
}

export function montar(contenedor) {
    let datos = null;
    let filtro = null;
    const contador = crearContador();

    const tabla = crearTabla({
        titulo: 'Usuarios de almacén',
        vacio: 'No hay usuarios.',
        columnas: [
            { titulo: 'Nombre', valor: (u) => u.nombre, clase: 'min-w-[14rem]' },
            { titulo: 'Usuario', valor: (u) => el('span', { class: 'font-mono' }, u.usuario) },
            { titulo: 'Rol', valor: (u) => (u.esAdmin ? el('span', { class: 'badge-azul' }, 'Administrador') : el('span', { class: 'badge-gris' }, 'Operario')) },
            {
                titulo: 'Acciones', clase: 'text-right', fija: true,
                valor: (u) => el('div', { class: 'flex justify-end gap-2' },
                    el('button', { type: 'button', class: 'btn-secundario btn-sm', onclick: () => editar(u) }, 'Editar'),
                    el('button', { type: 'button', class: 'btn-secundario btn-sm text-red-700 hover:bg-red-50', onclick: () => eliminar(u) }, 'Eliminar'),
                ),
            },
        ],
    });

    function pintar() {
        if (!datos) return;
        const visibles = filtro ? datos.usuarios.filter(filtro) : datos.usuarios;
        tabla.actualizar(visibles);
        actualizarContador(contador, visibles.length, datos.usuarios.length, Boolean(filtro));
    }

    const sync = crearSincronizacion({
        obtener: () => pedir('usuarios:listar'),
        alRecibir: (d) => { datos = d; pintar(); },
        alFallarSinDatos: (e) => tabla.error(`No se pudo cargar (${e.message}). Reintentando…`),
    });

    // ---------- Acciones ----------
    function nuevo() {
        abrirFormulario({
            titulo: 'Nuevo usuario',
            descripcion: 'Registrar pide la clave de un administrador.',
            textoConfirmar: 'Registrar',
            campos: [
                campoTexto({ id: 'usuario-nombre', name: 'nombre', etiqueta: 'Nombre completo', required: true, minlength: 3, maxlength: 100 }),
                campoTexto({
                    id: 'usuario-usuario', name: 'usuario', etiqueta: 'Usuario', required: true, minlength: 2, maxlength: 50,
                    pattern: '[A-Za-z0-9._\\-]+', ayuda: 'Sin espacios: letras, números, punto o guiones. Es lo que queda en el historial y no se cambia.',
                }),
                ...camposClave({ requerida: true }),
            ],
            alConfirmar: async (d) => {
                verificarClaves(d);
                const r = await pedirConClave('usuarios:crear', { nombre: d.nombre, usuario: d.usuario, claveNueva: d.claveNueva }, {
                    titulo: 'Registrar usuario', descripcion: `${d.usuario} · ${d.nombre}. Ingrese la clave de un administrador.`,
                });
                toast.exito(`Usuario ${r.usuario} registrado.`);
                sync.cargar();
            },
        });
    }

    function editar(u) {
        abrirFormulario({
            titulo: `Editar ${u.usuario}`,
            descripcion: 'Puede cambiar el nombre y la clave. Guardar pide la clave de un administrador.',
            campos: [
                campoTexto({ id: 'usuario-nombre', name: 'nombre', etiqueta: 'Nombre completo', required: true, minlength: 3, maxlength: 100, value: u.nombre }),
                campoTexto({ id: 'usuario-usuario', etiqueta: 'Usuario', value: u.usuario, readonly: true, class: 'campo mt-1 bg-slate-100 text-slate-500' }),
                ...camposClave({ requerida: false }),
            ],
            alConfirmar: async (d) => {
                verificarClaves(d);
                const r = await pedirConClave('usuarios:modificar', { usuario: u.usuario, nombre: d.nombre, claveNueva: d.claveNueva || null }, {
                    titulo: `Guardar cambios de ${u.usuario}`, descripcion: 'Ingrese la clave de un administrador.',
                });
                toast.exito(`Usuario ${r.usuario} actualizado${r.cambioClave ? ' (nueva clave)' : ''}.`);
                sync.cargar();
            },
        });
    }

    async function eliminar(u) {
        try {
            const r = await pedirConClave('usuarios:eliminar', { usuario: u.usuario }, {
                titulo: `Eliminar a ${u.usuario}`,
                descripcion: `${u.nombre} ya no podrá firmar acciones. Su nombre se mantiene en el historial de los documentos. Ingrese la clave de un administrador para confirmar.`,
            });
            toast.exito(`Usuario ${r.usuario} eliminado.`);
            sync.cargar();
        } catch (e) {
            toast.error(e);
        }
    }

    // ---------- Armado ----------
    const buscador = crearBuscador({
        id: 'buscar-usuario', etiqueta: 'Buscar por nombre o usuario',
        alCambiar: (texto) => {
            const palabras = sinTildes(texto).split(/\s+/).filter(Boolean);
            filtro = palabras.length ? (u) => palabras.every((p) => sinTildes(`${u.nombre} ${u.usuario}`).includes(p)) : null;
            pintar();
        },
    });
    buscador.querySelector('input').placeholder = 'Ej. CARLOS o jsantos';

    vaciar(contenedor,
        el('div', { class: 'space-y-4' },
            barraVista(buscador, el('div', { class: 'flex flex-col items-start gap-2 sm:items-end' },
                el('button', { type: 'button', class: 'btn-primario', onclick: nuevo }, '+ Nuevo usuario'),
                sync.indicador)),
            tarjeta({
                titulo: 'Usuarios de almacén',
                descripcion: 'Cada operario firma sus acciones con su clave. Los administradores se definen en el servidor (ADMINISTRADORES).',
                contador, tabla,
            }),
        ),
    );
    tabla.cargando();
    sync.cargar();
    return sync.detener;
}
