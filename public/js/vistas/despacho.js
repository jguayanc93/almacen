// Despacho: Principal / M&M × Local / Provincia. Paso siguiente al almacén: los documentos llegan
// tras el checking, se les hace el check de despacho, se embalan y salen en los carros.
//
// Tres tablas: Por llegar (lo que sigue en el almacén) → Check de despacho → Por embalar, agrupadas
// como salen los carros: en Local por ruta, en Provincia por transportista.
// Se sincroniza sola (ver componentes/sincronizacion.js).
import { el, vaciar } from '../dom.js';
import { pedir, pedirConClave } from '../api.js';
import { toast } from '../ui/toast.js';
import { crearTabla } from '../componentes/tabla.js';
import { crearSincronizacion, crearBuscador, barraVista } from '../componentes/sincronizacion.js';
import { documentoYCliente, documentoYClienteLado, crearContador, actualizarContador, tarjeta } from '../componentes/piezas.js';
import { badgeEstado, chipsZonas, crearFiltro, enlaceAsignarRuta } from '../formato.js';

const SIN_RUTA = 'Sin ruta asignada';

export function montar(contenedor, { pantalla }) {
    const { almacen, salida } = pantalla.parametros;
    const esLocal = salida === 'L';

    let datos = null;
    let filtro = null;
    const enProceso = new Set();

    // ---------- Columnas ----------
    const agrupar = (f) => (esLocal && f.grupo !== SIN_RUTA ? `Ruta ${f.grupo}` : f.grupo);

    /**
     * Local: referencia de la ruta + dirección. Provincia: departamento / provincia + dirección.
     * `lado`: tabla que va lado a lado en pantallas anchas (2xl): la dirección se acorta más (completa al pasar el mouse).
     */
    function lugar(f, { lado = false } = {}) {
        const principal = esLocal
            ? (f.ruta?.asignada ? f.ruta.referencia : null)
            : [f.departamento, f.provincia].filter(Boolean).join(' · ');
        return el('div', { class: 'min-w-[12rem]' },
            principal ? el('div', { class: 'font-medium text-slate-900' }, principal)
                : esLocal ? el('div', { class: 'flex flex-wrap items-center gap-2' },
                    el('span', { class: 'badge-gris cursor-help', title: f.ruta?.motivo ?? '' }, 'Sin ruta'),
                    enlaceAsignarRuta(f.documento)) : null,
            f.destino ? el('div', { class: `max-w-sm truncate text-xs text-slate-500 ${lado ? '2xl:max-w-[16rem]' : ''}`, title: f.destino }, f.destino) : null,
        );
    }
    const tituloLugar = esLocal ? 'Referencia / dirección' : 'Destino';
    const columnaLugar = { titulo: tituloLugar, valor: (f) => lugar(f) };
    const columnaLugarLado = { titulo: tituloLugar, valor: (f) => lugar(f, { lado: true }) };

    function boton(fila, texto, fn) {
        const ocupado = enProceso.has(fila.documento);
        return el('div', { class: 'flex justify-end' },
            el('button', {
                type: 'button', disabled: ocupado, class: 'btn-primario btn-sm whitespace-nowrap',
                onclick: () => ejecutar(fila, fn),
            }, ocupado ? 'Procesando…' : texto));
    }

    // ---------- Tablas ----------
    const contadores = { porLlegar: crearContador(), check: crearContador(), embalar: crearContador() };

    const tablaPorLlegar = crearTabla({
        titulo: 'Por llegar', agrupar,
        vacio: 'No hay documentos en el almacén para esta salida.',
        columnas: [
            { titulo: 'Documento', valor: documentoYCliente },
            { titulo: 'Estado en almacén', valor: (f) => badgeEstado(f.estado) },
            { titulo: 'Zonas', valor: (f) => chipsZonas(f.zonas) },
            columnaLugar,
        ],
    });

    const tablaCheck = crearTabla({
        titulo: 'Check de despacho', agrupar,
        vacio: 'No hay documentos esperando el check de despacho.',
        columnas: [
            { titulo: 'Documento', valor: documentoYClienteLado },
            columnaLugarLado,
            { titulo: 'Acción', valor: (f) => boton(f, 'Check de despacho', check), clase: 'text-right', fija: true },
        ],
    });

    const tablaEmbalar = crearTabla({
        titulo: 'Por embalar', agrupar,
        vacio: 'No hay documentos por embalar.',
        columnas: [
            { titulo: 'Documento', valor: documentoYClienteLado },
            columnaLugarLado,
            { titulo: 'Check por', valor: (f) => f.checkPor || '—' },
            { titulo: 'Acción', valor: (f) => boton(f, 'Embalar', embalar), clase: 'text-right', fija: true },
        ],
    });
    const tablas = [tablaPorLlegar, tablaCheck, tablaEmbalar];

    // ---------- Acciones ----------
    async function ejecutar(fila, fn) {
        if (enProceso.has(fila.documento)) return;
        enProceso.add(fila.documento);
        pintar();
        try {
            await fn(fila);
        } catch (e) {
            toast.error(e);
        } finally {
            enProceso.delete(fila.documento);
            await sync.cargar();
        }
    }

    const conClave = (evento, fila, titulo, descripcion) => pedirConClave(evento, { documento: fila.documento, almacen, salida }, {
        titulo, descripcion: `${fila.cliente ? `${fila.cliente}. ` : ''}${descripcion}`,
    });

    async function check(fila) {
        await conClave('despacho:check', fila, `Check de despacho de ${fila.documento}`,
            'Confirma que el documento llegó del almacén y fue revisado. Pasará a "Por embalar".');
        toast.exito(`Check de despacho de ${fila.documento} registrado.`);
    }

    async function embalar(fila) {
        await conClave('despacho:embalar', fila, `Embalar ${fila.documento}`,
            'Confirma que el pedido quedó embalado y listo para salir en el carro.');
        toast.exito(`${fila.documento} embalado: listo para salir.`);
    }

    // ---------- Datos ----------
    function pintar() {
        if (!datos) return;
        const aplicar = (lista) => (filtro ? lista.filter(filtro) : lista);
        const vistas = { porLlegar: tablaPorLlegar, check: tablaCheck, embalar: tablaEmbalar };
        for (const nombre of Object.keys(vistas)) {
            const visibles = aplicar(datos[nombre]);
            vistas[nombre].actualizar(visibles);
            actualizarContador(contadores[nombre], visibles.length, datos[nombre].length, Boolean(filtro));
        }
    }

    const sync = crearSincronizacion({
        obtener: () => pedir('despacho:listar', { almacen, salida }),
        alRecibir: (d) => { datos = d; pintar(); },
        alFallarSinDatos: (e) => tablas.forEach((t) => t.error(`No se pudo cargar (${e.message}). Reintentando…`)),
    });

    // ---------- Armado ----------
    const buscador = crearBuscador({ id: 'buscar-despacho', alCambiar: (texto) => { filtro = crearFiltro(texto); pintar(); } });
    const agrupado = esLocal ? 'Agrupado por ruta.' : 'Agrupado por transportista.';

    vaciar(contenedor,
        el('div', { class: 'space-y-4' },
            barraVista(buscador, sync.indicador),
            el('div', { class: 'grid gap-4 2xl:grid-cols-2' },
                tarjeta({
                    titulo: 'Check de despacho', descripcion: `Llegaron del almacén (checking hecho): revisar y dar el check. ${agrupado}`,
                    contador: contadores.check, tabla: tablaCheck,
                }),
                tarjeta({
                    titulo: 'Por embalar', descripcion: `Con check de despacho: embalar para que salgan en el carro. ${agrupado}`,
                    contador: contadores.embalar, tabla: tablaEmbalar,
                }),
            ),
            tarjeta({
                titulo: 'Por llegar', descripcion: `Documentos que siguen en el almacén, con el paso en que están. ${agrupado}`,
                contador: contadores.porLlegar, tabla: tablaPorLlegar,
            }),
        ),
    );

    tablas.forEach((t) => t.cargando());
    sync.cargar();
    return sync.detener;
}
