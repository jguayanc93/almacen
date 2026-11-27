// Pantallas maestro: Ventanilla, Almacén Principal y M&M (General / Local / Provincia).
//
// Tres tablas, igual que la versión actual: nuevos documentos, tablero de control (estado de los que
// aún tienen zonas pendientes) y checking. Se sincroniza sola (ver componentes/sincronizacion.js).
import { el, vaciar } from '../dom.js';
import { pedir, pedirConClave } from '../api.js';
import { toast } from '../ui/toast.js';
import { crearTabla } from '../componentes/tabla.js';
import { crearSincronizacion, crearBuscador, barraVista } from '../componentes/sincronizacion.js';
import { botonDocumento, documentoYClienteLado, crearContador, actualizarContador, tarjeta } from '../componentes/piezas.js';
import { badgeEstado, chipsZonas, vistaRuta, vistaTipo, crearFiltro } from '../formato.js';

export function montar(contenedor, { pantalla }) {
    const { almacen, salida } = pantalla.parametros;
    const esVentanilla = almacen === 'ventanilla';

    let datos = null;
    let filtro = null;
    const enProceso = new Set();

    // ---------- Tablas ----------
    const contadores = { nuevos: crearContador(), estados: crearContador(), checking: crearContador() };

    const tablaNuevos = crearTabla({
        titulo: 'Nuevos documentos',
        vacio: 'No hay documentos programados.',
        columnas: [
            { titulo: 'Fecha', valor: (f) => el('div', { class: 'whitespace-nowrap' }, el('div', {}, f.fecha), el('div', { class: 'text-xs text-slate-500' }, f.hora)) },
            { titulo: 'Documento', valor: (f) => el('div', {}, vistaTipo(f.tipo), el('div', {}, botonDocumento(f))) },
            { titulo: 'Cliente', valor: (f) => f.cliente, clase: 'min-w-[12rem]' },
            { titulo: 'Zonas', valor: (f) => chipsZonas(f.zonas) },
            ...(esVentanilla ? [] : [{ titulo: 'Ruta', valor: (f) => vistaRuta(f.ruta, { documento: f.documento }) }]),
        ],
    });

    const tablaEstados = crearTabla({
        titulo: 'Tablero de control',
        vacio: 'No hay documentos con zonas pendientes.',
        columnas: [
            { titulo: 'Documento', valor: documentoYClienteLado },
            { titulo: 'Estado', valor: (f) => badgeEstado(f.estado) },
        ],
    });

    const tablaChecking = crearTabla({
        titulo: 'Checking',
        vacio: 'No hay documentos para checking.',
        columnas: [
            { titulo: 'Documento', valor: documentoYClienteLado },
            {
                titulo: 'Situación',
                valor: (f) => f.listo
                    ? el('span', { class: 'badge-verde' }, 'Listo para checking')
                    : el('span', { class: 'badge-gris', title: 'Aún hay zonas sin confirmar' }, 'Faltan zonas'),
            },
            { titulo: 'Acción', valor: botonChecking, clase: 'text-right', fija: true },
        ],
    });
    const tablas = [tablaNuevos, tablaEstados, tablaChecking];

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
            await sync.cargar();
        }
    }

    // ---------- Datos ----------
    function pintar() {
        if (!datos) return;
        const aplicar = (lista) => (filtro ? lista.filter(filtro) : lista);
        const listas = { nuevos: datos.nuevos, estados: datos.estados, checking: datos.checking };
        const vistas = { nuevos: tablaNuevos, estados: tablaEstados, checking: tablaChecking };
        for (const [nombre, lista] of Object.entries(listas)) {
            const visibles = aplicar(lista);
            vistas[nombre].actualizar(visibles);
            actualizarContador(contadores[nombre], visibles.length, lista.length, Boolean(filtro));
        }
    }

    const sync = crearSincronizacion({
        obtener: () => pedir('maestro:listar', { almacen, salida }),
        alRecibir: (d) => { datos = d; pintar(); },
        alFallarSinDatos: (e) => tablas.forEach((t) => t.error(`No se pudo cargar (${e.message}). Reintentando…`)),
    });

    // ---------- Armado ----------
    const buscador = crearBuscador({ id: 'buscar-maestro', alCambiar: (texto) => { filtro = crearFiltro(texto); pintar(); } });

    vaciar(contenedor,
        el('div', { class: 'space-y-4' },
            barraVista(buscador, sync.indicador),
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

    tablas.forEach((t) => t.cargando());
    sync.cargar();
    return sync.detener;
}
