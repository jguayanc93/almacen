// Estructura del menú (misma organización que tenía la versión anterior).
//  - modulo: ruta del módulo de vista
//  - room:   vista que se informa al servidor para recibir actualizaciones (ver src/sockets/v2/rooms.js)
//  - parametros: datos que recibe el módulo de la vista

/**
 * Pantalla maestro: misma vista para Ventanilla, Principal y M&M. Principal y M&M solo tienen "General"
 * (todas sus salidas: Local y Provincia); el servidor todavía acepta 'L' y 'P' por si se vuelven a usar.
 */
const maestro = (almacen, salida) => ({
    ruta: `#/maestro/${almacen}/${salida}`, modulo: './vistas/maestro.js', room: almacen,
    parametros: { almacen, salida },
});

/** Pantalla de despacho: principal | mym × L | P. */
const despacho = (almacen, salida) => ({
    ruta: `#/despacho/${almacen}/${salida}`, modulo: './vistas/despacho.js', room: 'despacho',
    parametros: { almacen, salida },
});

/** Pantalla de zona: z1 | z2 | z3 | desconocido (Principal) o mym (M&M · Zona única). */
const zona = (id) => ({
    ruta: `#/zona/${id}`, modulo: './vistas/zona.js', room: id === 'mym' ? 'zona-mym' : id,
    parametros: { zona: id },
});

/**
 * Pantalla de Opciones. Comparten la room 'opciones' para enterarse de los cambios.
 * "Buscar documento", "Modificar despacho" y "Retirar documento" son la misma vista con otra acción a la vista.
 * admin: solo administradores; pide la clave cada vez que se entra (ver ui/accesoAdmin.js).
 */
const opcion = (id, vista, parametros = {}, { admin = false } = {}) => ({
    ruta: `#/opciones/${id}`, modulo: `./vistas/${vista}.js`, room: 'opciones', parametros, admin,
});

/** Enlaces entre pantallas (atajos). */
export const enlaces = {
    documento: (documento) => `#/opciones/buscar-documento?doc=${encodeURIComponent(documento)}`,
    asignarRuta: (documento) => `#/opciones/rutas-clientes?documento=${encodeURIComponent(documento)}`,
    modificarDespacho: (documento) => `#/opciones/modificar-despacho?doc=${encodeURIComponent(documento)}`,
    retirarDocumento: (documento) => `#/opciones/retirar-documento?doc=${encodeURIComponent(documento)}`,
};

export const MENU = [
    { id: 'inicio', titulo: 'Inicio', icono: 'inicio', ruta: '#/inicio', modulo: './vistas/inicio.js' },
    { id: 'ventanilla', titulo: 'Ventanilla', icono: 'ventanilla', ...maestro('ventanilla', 'G') },
    {
        id: 'principal', titulo: 'Almacén Principal', icono: 'almacen',
        hijos: [
            { id: 'principal-G', titulo: 'General', ...maestro('principal', 'G') },
            { separador: 'Zonas' },
            { id: 'z1', titulo: 'Zona 1', ...zona('z1') },
            { id: 'z2', titulo: 'Zona 2', ...zona('z2') },
            { id: 'z3', titulo: 'Zona 3', ...zona('z3') },
            { id: 'desconocido', titulo: 'Desconocido', ...zona('desconocido') },
        ],
    },
    {
        id: 'mym', titulo: 'Almacén M&M', icono: 'rayo',
        hijos: [
            { id: 'mym-G', titulo: 'General', ...maestro('mym', 'G') },
            { separador: 'Zonas' },
            { id: 'zona-mym', titulo: 'Zona única', ...zona('mym') },
        ],
    },
    {
        id: 'despacho', titulo: 'Despacho', icono: 'camion',
        hijos: [
            { id: 'despacho-1-L', titulo: 'Principal Local', ...despacho('principal', 'L') },
            { id: 'despacho-1-P', titulo: 'Principal Provincia', ...despacho('principal', 'P') },
            { id: 'despacho-8-L', titulo: 'M&M Local', ...despacho('mym', 'L') },
            { id: 'despacho-8-P', titulo: 'M&M Provincia', ...despacho('mym', 'P') },
        ],
    },
    {
        id: 'opciones', titulo: 'Opciones', icono: 'ajustes',
        hijos: [
            { id: 'buscar-documento', titulo: 'Buscar documento', ...opcion('buscar-documento', 'documento', { accion: null }) },
            { id: 'modificar-despacho', titulo: 'Modificar despacho', ...opcion('modificar-despacho', 'documento', { accion: 'salida' }, { admin: true }) },
            { id: 'retirar-documento', titulo: 'Retirar documento', ...opcion('retirar-documento', 'documento', { accion: 'retirar' }, { admin: true }) },
            { separador: 'Administración' },
            { id: 'rutas-clientes', titulo: 'Rutas de clientes', ...opcion('rutas-clientes', 'rutas', {}, { admin: true }) },
            { id: 'usuarios', titulo: 'Usuarios de almacén', ...opcion('usuarios', 'usuarios', {}, { admin: true }) },
        ],
    },
];

/** Lista plana de pantallas con su título completo ("Almacén Principal · General"). */
export function pantallas() {
    const lista = [];
    for (const item of MENU) {
        if (item.hijos) {
            for (const hijo of item.hijos) {
                if (hijo.separador) continue;
                lista.push({ ...hijo, grupo: item.titulo, tituloCompleto: `${item.titulo} · ${hijo.titulo}` });
            }
        } else {
            lista.push({ ...item, grupo: null, tituloCompleto: item.titulo });
        }
    }
    return lista;
}

// Íconos (trazos SVG 24x24, estilo línea)
export const ICONOS = {
    inicio: 'M3 12l9-9 9 9M5 10v10h5v-6h4v6h5V10',
    ventanilla: 'M16 11V7a4 4 0 00-8 0v4M5 9h14l1 12H4L5 9z',
    almacen: 'M3 12l2-3m0 0l7-4 7 4M5 9v10a1 1 0 001 1h12a1 1 0 001-1V9m-9 3l3 3m0 0l3-3m-3 3V8',
    rayo: 'M13 10V3L4 14h7v7l9-11h-7z',
    camion: 'M3 7h11v9H3zM14 10h4l3 3v3h-7M7 19a2 2 0 100-4 2 2 0 000 4zm10 0a2 2 0 100-4 2 2 0 000 4z',
    ajustes: 'M12 15a3 3 0 100-6 3 3 0 000 6zM19.4 15a1.7 1.7 0 00.3 1.8l.1.1a2 2 0 11-2.8 2.8l-.1-.1a1.7 1.7 0 00-1.8-.3 1.7 1.7 0 00-1 1.5V21a2 2 0 11-4 0v-.1a1.7 1.7 0 00-1.1-1.5 1.7 1.7 0 00-1.8.3l-.1.1a2 2 0 11-2.8-2.8l.1-.1a1.7 1.7 0 00.3-1.8 1.7 1.7 0 00-1.5-1H3a2 2 0 110-4h.1a1.7 1.7 0 001.5-1.1 1.7 1.7 0 00-.3-1.8l-.1-.1a2 2 0 112.8-2.8l.1.1a1.7 1.7 0 001.8.3H9a1.7 1.7 0 001-1.5V3a2 2 0 114 0v.1a1.7 1.7 0 001 1.5 1.7 1.7 0 001.8-.3l.1-.1a2 2 0 112.8 2.8l-.1.1a1.7 1.7 0 00-.3 1.8V9a1.7 1.7 0 001.5 1H21a2 2 0 110 4h-.1a1.7 1.7 0 00-1.5 1z',
    flecha: 'M9 5l7 7-7 7',
    menu: 'M4 6h16M4 12h16M4 18h16',
    cerrar: 'M6 18L18 6M6 6l12 12',
    // pasos de una zona en el maestro
    reloj: 'M12 7v5l3 2M12 21a9 9 0 100-18 9 9 0 000 18z',
    impresora: 'M7 9V4h10v5M7 17H5a2 2 0 01-2-2v-4a2 2 0 012-2h14a2 2 0 012 2v4a2 2 0 01-2 2h-2M7 14h10v6H7z',
    caja: 'M21 8l-9-5-9 5m18 0l-9 5m9-5v8l-9 5m0-8L3 8m9 5v8M3 8v8l9 5',
    check: 'M5 13l4 4L19 7',
    candado: 'M7 11V7a5 5 0 0110 0v4M5 11h14v10H5z',
};

export function crearIcono(nombre, clases = 'h-5 w-5') {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('class', `shrink-0 ${clases}`);
    const path = document.createElementNS(ns, 'path');
    path.setAttribute('d', ICONOS[nombre] ?? '');
    svg.appendChild(path);
    return svg;
}
