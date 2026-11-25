// Tabla reutilizable para todas las vistas.
//
// const t = crearTabla({
//   columnas: [
//     { titulo: 'Documento', valor: (f) => f.documento },
//     { titulo: 'Estado', valor: (f) => el('span', { class: 'badge-verde' }, f.estado) },
//   ],
//   vacio: 'No hay documentos nuevos',
// });
// contenedor.append(t.elemento);
// t.cargando(); ... t.actualizar(filas); ... t.error('No se pudo cargar');
import { el, vaciar } from '../dom.js';

export function crearTabla({ columnas, vacio = 'Sin registros.', titulo = null }) {
    const cuerpo = el('tbody');
    const tabla = el('table', { class: 'tabla' },
        titulo ? el('caption', { class: 'sr-only' }, titulo) : null,
        el('thead', {}, el('tr', {}, columnas.map((c) => el('th', { scope: 'col', class: c.clase ?? null }, c.titulo)))),
        cuerpo,
    );
    const elemento = el('div', { class: 'max-h-[70vh] overflow-auto' }, tabla);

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

    function actualizar(filas = []) {
        tabla.removeAttribute('aria-busy');
        if (!filas.length) {
            vaciar(cuerpo, filaMensaje(vacio, 'text-slate-400'));
            return;
        }
        vaciar(cuerpo, filas.map((fila, i) =>
            el('tr', {}, columnas.map((c) => el('td', { class: c.clase ?? null }, c.valor(fila, i) ?? '')))
        ));
    }

    return { elemento, cargando, error, actualizar };
}
