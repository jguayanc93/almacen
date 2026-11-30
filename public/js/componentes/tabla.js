// Tabla reutilizable para todas las vistas.
//
// const t = crearTabla({
//   columnas: [
//     { titulo: 'Documento', valor: (f) => f.documento },
//     { titulo: 'Estado', valor: (f) => el('span', { class: 'badge-verde' }, f.estado) },
//     { titulo: 'Acción', valor: (f) => boton(f), fija: true },  // fija: pegada a la derecha, siempre a la vista
//   ],
//   vacio: 'No hay documentos nuevos',
//   agrupar: (f) => f.grupo,   // opcional: filas ya ordenadas por grupo → fila de título por grupo
//   claseFila: (f) => f.marcada ? 'bg-amber-50' : null,  // opcional: resaltar filas
// });
// contenedor.append(t.elemento);
// t.cargando(); ... t.actualizar(filas); ... t.error('No se pudo cargar');
import { el, vaciar } from '../dom.js';

export function crearTabla({ columnas, vacio = 'Sin registros.', titulo = null, agrupar: agruparFijo = null, claseFila = null }) {
    const claseCelda = (c) => [c.clase, c.fija ? 'celda-fija' : null].filter(Boolean).join(' ') || null;
    const cuerpo = el('tbody');
    const tabla = el('table', { class: 'tabla' },
        titulo ? el('caption', { class: 'sr-only' }, titulo) : null,
        el('thead', {}, el('tr', {}, columnas.map((c) => el('th', { scope: 'col', class: claseCelda(c) }, c.titulo)))),
        cuerpo,
    );
    const elemento = el('div', { class: 'max-h-[70vh] overflow-auto' }, tabla);

    // Con columna fija: si la tabla no entra a lo ancho, una sombra marca que la columna fija va encima del resto.
    if (columnas.some((c) => c.fija) && typeof ResizeObserver === 'function') {
        const revisar = () => elemento.classList.toggle('tabla-desborda', elemento.scrollWidth > elemento.clientWidth + 1);
        const observador = new ResizeObserver(revisar);
        observador.observe(elemento);
        observador.observe(tabla);
    }

    function filaMensaje(texto, clase) {
        return el('tr', {}, el('td', { colspan: columnas.length, class: `py-8 text-center ${clase}` }, texto));
    }

    function cargando(texto = 'Cargando…') {
        tabla.setAttribute('aria-busy', 'true');
        vaciar(cuerpo, filaMensaje(texto, 'text-slate-400 animate-pulse'));
    }

    function error(texto = 'No se pudo cargar la información.') {
        tabla.removeAttribute('aria-busy');
        vaciar(cuerpo, filaMensaje(texto, 'text-red-600'));
    }

    const fila = (f, i) => el('tr', { class: claseFila?.(f) ?? null }, columnas.map((c) => el('td', { class: claseCelda(c) }, c.valor(f, i) ?? '')));

    function filaGrupo(nombre, cantidad) {
        return el('tr', { class: 'fila-grupo' },
            el('th', { colspan: columnas.length, scope: 'colgroup' },
                el('span', {}, nombre),
                el('span', { class: 'ml-2 font-normal normal-case text-slate-500' }, cantidad === 1 ? '1 documento' : `${cantidad} documentos`),
            ));
    }

    /** opciones (para esta vez): { vacio, agrupar } reemplazan a los de crearTabla; agrupar: null = sin grupos. */
    function actualizar(filas = [], opciones = {}) {
        const mensajeVacio = opciones.vacio ?? vacio;
        const agrupar = 'agrupar' in opciones ? opciones.agrupar : agruparFijo;
        tabla.removeAttribute('aria-busy');
        if (!filas.length) {
            vaciar(cuerpo, filaMensaje(mensajeVacio, 'text-slate-400'));
            return;
        }
        if (!agrupar) {
            vaciar(cuerpo, filas.map(fila));
            return;
        }
        const cantidades = new Map();
        for (const f of filas) cantidades.set(agrupar(f), (cantidades.get(agrupar(f)) ?? 0) + 1);
        const nodos = [];
        let actual;
        filas.forEach((f, i) => {
            const grupo = agrupar(f);
            if (grupo !== actual) {
                actual = grupo;
                nodos.push(filaGrupo(grupo, cantidades.get(grupo)));
            }
            nodos.push(fila(f, i));
        });
        vaciar(cuerpo, nodos);
    }

    return { elemento, cargando, error, actualizar };
}
