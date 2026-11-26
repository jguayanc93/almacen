// "Buscar documento": encuentra un documento programado (de cualquier fecha) y muestra su recorrido:
// programado → impresión por zona → picking → checking → check de despacho → embalado, con quién y
// cuándo hizo cada paso; además la guía del ERP (solo lectura) y las acciones administrativas
// (cambios de salida, retiro).
const repo = require('../repositorios/seguimiento.repo');
const { leerDocumento } = require('../repositorios/zonas.repo');
const { detalleDocumento } = require('./documento.service');
const { accionesDeDocumento } = require('./registroAdmin');
const { CASILLAS, NOMBRES_CASILLAS } = require('../utils/zonas');
const { formatearHora, tipoComprobante, nombreDespacho, nombreAlmacen } = require('../utils/formato');
const { ErrorApp } = require('../utils/errores');

const LIMITE = 30;
const n = (valor) => Number(valor) || 0;

// despacho (BD) <-> salida (pantallas)
const SALIDA_DE_DESPACHO = { 1: 'V', 3: 'L', 4: 'P' };

async function buscar(texto) {
    const limpio = String(texto ?? '').replace(/\s+/g, ' ').trim();
    if (limpio.length < 3) throw new ErrorApp('Escriba al menos 3 caracteres del número o del cliente.', 'BUSQUEDA_CORTA');
    if (limpio.length > 60) throw new ErrorApp('La búsqueda es demasiado larga.', 'BUSQUEDA_LARGA');

    const filas = await repo.buscarDocumentos(limpio, LIMITE + 1);
    const vistos = new Set(); // un documento reprogramado puede tener varias filas: se muestra una
    const resultados = [];
    for (const f of filas.slice(0, LIMITE)) {
        if (vistos.has(f.documento)) continue;
        vistos.add(f.documento);
        resultados.push({
            documento: f.documento,
            tipo: tipoComprobante(f.documento),
            cliente: f.cliente,
            fecha: f.fecha,
            hora: formatearHora(f.hora),
            salida: nombreDespacho(f.despacho),
            almacen: nombreAlmacen(f.almacen),
            estado: f.estado,
            retirado: n(f.retirado) === 1,
        });
    }
    return { resultados, hayMas: filas.length > LIMITE };
}

const unicos = (valores) => [...new Set(valores.map((v) => String(v ?? '').trim()).filter(Boolean))];

/** Avance por zona. En M&M (zona única) todas las casillas del documento se muestran como una sola. */
function avanceZonas(doc) {
    if (!doc) return [];
    const marcadas = NOMBRES_CASILLAS.filter((c) => n(doc.casillas[c].marcada) === 1);
    const zonas = marcadas.map((c) => {
        const k = doc.casillas[c];
        return {
            zona: CASILLAS[c].nombre,
            impreso: n(k.imp) >= 1, impresoPor: k.impUsr || null,
            pickeado: n(k.pick) >= 1, pickeadoPor: k.pickUsr || null,
            confirmado: n(k.conf) === 1,
        };
    });
    if (parseInt(doc.almacen, 10) !== 8 || zonas.length <= 1) return zonas;
    return [{
        zona: 'Zona única',
        impreso: zonas.every((z) => z.impreso), impresoPor: unicos(zonas.map((z) => z.impresoPor)).join(', ') || null,
        pickeado: zonas.every((z) => z.pickeado), pickeadoPor: unicos(zonas.map((z) => z.pickeadoPor)).join(', ') || null,
        confirmado: zonas.every((z) => z.confirmado),
    }];
}

function armarPasos({ detalle, doc, pasos, esVentanilla }) {
    const zonas = avanceZonas(doc);
    const p = pasos ?? {};
    const lista = [
        { id: 'programado', titulo: 'Programado', hecho: true, cuando: [detalle.fecha, detalle.hora].filter(Boolean).join(' ') },
        {
            id: 'impreso', titulo: 'Hoja de picking impresa',
            hecho: zonas.length > 0 && zonas.every((z) => z.impreso), parcial: zonas.some((z) => z.impreso),
            cuando: p.hora_imp ?? null,
            zonas: zonas.map((z) => ({ zona: z.zona, hecho: z.impreso, estado: z.impreso ? 'Impresa' : 'Pendiente', por: z.impresoPor })),
        },
        {
            id: 'picking', titulo: 'Picking confirmado',
            hecho: n(doc?.piking) === 1, parcial: zonas.some((z) => z.pickeado),
            cuando: p.hora_pick ?? null,
            zonas: zonas.map((z) => ({
                zona: z.zona, hecho: z.confirmado,
                estado: z.confirmado ? 'Confirmado' : z.pickeado ? 'En picking' : 'Pendiente',
                por: z.pickeadoPor,
            })),
        },
        { id: 'checking', titulo: 'Checking', hecho: detalle.conChecking, por: p.checking_usr || null, cuando: p.hora_check ?? null },
    ];
    if (!esVentanilla) {
        lista.push(
            { id: 'despacho', titulo: 'Check de despacho', hecho: n(p.checkeado) >= 1, por: p.despacho_usr || null, cuando: p.hora_despachocheck ?? null },
            { id: 'embalado', titulo: 'Embalado', hecho: n(p.embalado) === 1, por: p.em_usr || null, cuando: p.hora_embalado ?? null },
        );
    }
    return lista;
}

/** Recorrido completo de un documento. */
async function seguimientoDocumento(documento) {
    const detalle = await detalleDocumento(documento); // lanza NO_ENCONTRADO si no existe
    const [doc, pasos, guia, acciones] = await Promise.all([
        leerDocumento(documento),
        repo.pasosDocumento(documento),
        repo.guiaDeDocumento(documento).catch(() => null), // el ERP es solo informativo: si falla, se omite
        accionesDeDocumento(documento).catch((err) => {
            console.error('[v2] no se pudo leer el registro de administración:', err.message);
            return [];
        }),
    ]);
    const despacho = n(doc?.despacho);
    const esVentanilla = despacho === 1;
    const retiro = [...acciones].reverse().find((a) => a.accion === 'retirar') ?? null;
    const embalado = n(pasos?.embalado) === 1;

    return {
        ...detalle,
        salida: SALIDA_DE_DESPACHO[despacho] ?? null,
        generado: new Date().toISOString(),
        pasos: armarPasos({ detalle, doc, pasos, esVentanilla }),
        guia,
        retiro: detalle.retirado
            ? { por: retiro?.usuario ?? null, fecha: retiro?.fecha ?? null, motivo: retiro?.motivo ?? null }
            : null,
        historial: acciones.map((a) => ({ fecha: a.fecha, usuario: a.usuario, accion: a.accion, detalle: describirAccion(a) })),
        puede: {
            cambiarSalida: !detalle.retirado && !embalado,
            retirar: !detalle.retirado,
        },
    };
}

const NOMBRE_SALIDA = { V: 'Ventanilla', L: 'Local', P: 'Provincia' };

function describirAccion(a) {
    if (a.accion === 'retirar') return `Retiró el documento. Motivo: ${a.motivo}`;
    if (a.accion === 'cambiar-salida') {
        return `Cambió la salida de ${NOMBRE_SALIDA[a.de] ?? a.de} a ${NOMBRE_SALIDA[a.a] ?? a.a}. Motivo: ${a.motivo}`;
    }
    return a.accion;
}

module.exports = { buscar, seguimientoDocumento, SALIDA_DE_DESPACHO, NOMBRE_SALIDA };
