// Pantallas de zona: Zona 1, 2, 3 y Desconocido (Almacén Principal) y M&M · Zona única.
//
// Tres tablas: Por imprimir → Impresos → En picking. Imprimir abre la hoja de picking en el diálogo de
// impresión del navegador. Imprimir, picking y confirmar piden el número de trabajador.
// Cada tabla se puede minimizar (p.ej. "Por imprimir" para trabajar solo con los impresos); cada PC lo
// recuerda por pantalla y, minimizada, avisa "+N nuevos" si llegan documentos.
// Se sincroniza sola (ver componentes/sincronizacion.js).
import { el, vaciar } from '../dom.js';
import { pedir, pedirConClave } from '../api.js';
import { toast } from '../ui/toast.js';
import { crearTabla } from '../componentes/tabla.js';
import { crearSincronizacion, crearBuscador, barraVista } from '../componentes/sincronizacion.js';
import { botonDocumento, documentoYClienteLado, crearContador, actualizarContador, tarjetaPlegable } from '../componentes/piezas.js';
import { imprimirHoja } from '../ui/hojaPicking.js';
import { vistaTipo, crearFiltro } from '../formato.js';

export function montar(contenedor, { pantalla }) {
    const { zona } = pantalla.parametros;
    const esMyM = zona === 'mym';

    let datos = null;
    let filtro = null;
    const enProceso = new Set();

    // ---------- Botones de acción ----------
    function boton(fila, texto, fn, { secundario = false } = {}) {
        const ocupado = enProceso.has(fila.documento);
        return el('button', {
            type: 'button', disabled: ocupado,
            class: `${secundario ? 'btn-secundario' : 'btn-primario'} btn-sm whitespace-nowrap`,
            onclick: () => ejecutar(fila, fn),
        }, ocupado && !secundario ? 'Procesando…' : texto);
    }

    const acciones = (...botones) => el('div', { class: 'flex justify-end gap-2' }, ...botones);

    function avance(fila) {
        if (esMyM || fila.avance.total <= 1) return el('span', { class: 'text-slate-400' }, '—');
        return el('span', { class: 'badge-gris' }, `${fila.avance.confirmadas} de ${fila.avance.total} zonas`);
    }

    function accionPicking(fila) {
        const reimprimir = boton(fila, 'Reimprimir', reimprimirHoja, { secundario: true });
        if (fila.accion === 'confirmar') return acciones(reimprimir, boton(fila, 'Confirmar picking', confirmar));
        const espera = fila.accion === 'esperando-otras'
            ? el('span', { class: 'badge-ambar', title: 'Esta zona terminó; faltan otras zonas del documento' }, 'Esperando otras zonas')
            : el('span', { class: 'badge-verde', title: 'Todas las zonas confirmadas; falta el checking en el maestro' }, 'Esperando checking');
        return acciones(reimprimir, espera);
    }

    // ---------- Tablas ----------
    const contadores = { imprimir: crearContador(), impresos: crearContador(), picking: crearContador() };

    const tablaImprimir = crearTabla({
        titulo: 'Por imprimir',
        vacio: 'No hay documentos por imprimir.',
        columnas: [
            { titulo: 'Fecha', valor: (f) => el('div', { class: 'whitespace-nowrap' }, el('div', {}, f.fecha), el('div', { class: 'text-xs text-slate-500' }, f.hora)) },
            { titulo: 'Documento', valor: (f) => el('div', {}, vistaTipo(f.tipo), el('div', {}, botonDocumento(f))) },
            { titulo: 'Cliente', valor: (f) => f.cliente, clase: 'min-w-[12rem]' },
            { titulo: 'Despacho', valor: (f) => f.despacho },
            { titulo: 'Acción', valor: (f) => acciones(boton(f, 'Imprimir', imprimir)), clase: 'text-right', fija: true },
        ],
    });

    const tablaImpresos = crearTabla({
        titulo: 'Impresos',
        vacio: 'No hay hojas impresas esperando picking.',
        columnas: [
            { titulo: 'Documento', valor: documentoYClienteLado },
            { titulo: 'Impreso por', valor: (f) => f.impresoPor || '—' },
            {
                titulo: 'Acción', clase: 'text-right', fija: true,
                valor: (f) => acciones(boton(f, 'Reimprimir', reimprimirHoja, { secundario: true }), boton(f, 'Iniciar picking', iniciarPicking)),
            },
        ],
    });

    const tablaPicking = crearTabla({
        titulo: 'En picking',
        vacio: 'No hay documentos en picking.',
        columnas: [
            { titulo: 'Documento', valor: documentoYClienteLado },
            { titulo: 'Pickeado por', valor: (f) => f.pickeadoPor || '—' },
            { titulo: 'Zonas confirmadas', valor: avance },
            { titulo: 'Acción', valor: accionPicking, clase: 'text-right', fija: true },
        ],
    });
    const tablas = [tablaImprimir, tablaImpresos, tablaPicking];

    // ---------- Acciones ----------
    async function ejecutar(fila, fn) {
        if (enProceso.has(fila.documento)) return;
        enProceso.add(fila.documento);
        pintar();
        let cambio = true;
        try {
            cambio = (await fn(fila)) !== false;
        } catch (e) {
            toast.error(e);
        } finally {
            enProceso.delete(fila.documento);
            if (cambio) await sync.cargar(); else pintar();
        }
    }

    const nombreZona = pantalla.titulo === 'Zona única' ? 'M&M · Zona única' : pantalla.titulo;
    const conClave = (evento, fila, titulo, descripcion) => pedirConClave(evento, { documento: fila.documento, zona }, {
        titulo, descripcion: `${fila.cliente ? `${fila.cliente}. ` : ''}${descripcion}`,
    });

    async function imprimir(fila) {
        const r = await conClave('zona:imprimir', fila, `Imprimir hoja de ${fila.documento}`,
            `Se imprimirá la hoja de picking de ${nombreZona} y el documento pasará a "Impresos".`);
        await imprimirConAviso(r.hoja, `Hoja de picking de ${r.documento} enviada a imprimir.`);
    }

    async function reimprimirHoja(fila) {
        const r = await pedir('zona:reimprimir', { documento: fila.documento, zona });
        await imprimirConAviso(r.hoja, `Reimpresión de ${r.documento} enviada a imprimir.`);
        return false; // no cambia datos: no hace falta recargar
    }

    async function imprimirConAviso(hoja, mensaje) {
        try {
            await imprimirHoja(hoja);
            toast.exito(mensaje);
        } catch (e) {
            // el documento ya quedó marcado: se puede volver a imprimir con "Reimprimir"
            toast.error(`${e.message} Use "Reimprimir" para intentarlo de nuevo.`);
        }
    }

    async function iniciarPicking(fila) {
        await conClave('zona:picking', fila, `Iniciar picking de ${fila.documento}`,
            'Quedará registrado quién realiza el picking.');
        toast.exito(`Picking de ${fila.documento} iniciado.`);
    }

    async function confirmar(fila) {
        const r = await conClave('zona:confirmar', fila, `Confirmar picking de ${fila.documento}`,
            `Confirma que se recogieron todos los artículos de ${nombreZona}.`);
        toast.exito(r.completo
            ? `${r.documento} quedó listo para checking.`
            : `${r.documento} confirmado en ${nombreZona}. Faltan otras zonas.`);
    }

    // ---------- Datos ----------
    function pintar() {
        if (!datos) return;
        const aplicar = (lista) => (filtro ? lista.filter(filtro) : lista);
        const vistas = { imprimir: tablaImprimir, impresos: tablaImpresos, picking: tablaPicking };
        for (const nombre of Object.keys(vistas)) {
            const visibles = aplicar(datos[nombre]);
            vistas[nombre].actualizar(visibles);
            actualizarContador(contadores[nombre], visibles.length, datos[nombre].length, Boolean(filtro));
            tarjetas[nombre].documentos(datos[nombre].map((f) => f.documento));
        }
    }

    const sync = crearSincronizacion({
        obtener: () => pedir('zona:listar', { zona }),
        alRecibir: (d) => { datos = d; pintar(); },
        alFallarSinDatos: (e) => tablas.forEach((t) => t.error(`No se pudo cargar (${e.message}). Reintentando…`)),
    });

    // ---------- Armado ----------
    const buscador = crearBuscador({ id: 'buscar-zona', alCambiar: (texto) => { filtro = crearFiltro(texto); pintar(); } });

    const tarjetas = {
        imprimir: tarjetaPlegable({
            id: `zona-${zona}.imprimir`, titulo: 'Por imprimir',
            descripcion: esMyM ? 'Documentos de M&M que aún no tienen hoja de picking.' : `Documentos con artículos en ${nombreZona} que aún no tienen hoja de picking.`,
            contador: contadores.imprimir, tabla: tablaImprimir,
        }),
        impresos: tarjetaPlegable({
            id: `zona-${zona}.impresos`, titulo: 'Impresos', descripcion: 'Hoja impresa: falta iniciar el picking.',
            contador: contadores.impresos, tabla: tablaImpresos,
        }),
        picking: tarjetaPlegable({
            id: `zona-${zona}.picking`, titulo: 'En picking', descripcion: 'Al terminar de recoger, confirme el picking.',
            contador: contadores.picking, tabla: tablaPicking,
        }),
    };

    vaciar(contenedor,
        el('div', { class: 'space-y-4' },
            barraVista(buscador, sync.indicador),
            esMyM ? el('p', { class: 'rounded-lg border border-amber-200 bg-amber-50 px-4 py-2 text-sm text-amber-900' },
                'M&M trabaja cada documento completo: una sola hoja con todos sus artículos.') : null,
            tarjetas.imprimir.elemento,
            // items-start: si una se minimiza, no se estira al alto de la otra
            el('div', { class: 'grid items-start gap-4 2xl:grid-cols-2' }, tarjetas.impresos.elemento, tarjetas.picking.elemento),
        ),
    );

    tablas.forEach((t) => t.cargando());
    sync.cargar();
    return sync.detener;
}
