// "Rutas de clientes" (reemplaza "Crear ruta" de la versión actual).
//
// Cada cliente tiene sus direcciones en tbl01_api_almacen_rutas; un administrador les asigna la ruta
// (zona, p.ej. NORTE) y la referencia (lugar, p.ej. LINCE). Despacho Local agrupa por esa ruta.
// Diferencias con la versión actual: pide clave de administrador, confirma que se guardó de verdad,
// unifica mayúsculas y espacios (para que "SAN  MIGUEL" y "San Miguel" agrupen igual), guarda varias
// direcciones en una sola acción y avisa a las pantallas para que se reagrupen solas.
const { enTransaccion } = require('../db/ejecutar');
const repo = require('../repositorios/rutasClientes.repo');
const { resolverRuta, normalizar } = require('./rutas');
const { registrarAccion } = require('./registroAdmin');
const { ErrorApp } = require('../utils/errores');

const LIMITE = 25;
const MAX_CAMBIOS = 200;

/** Mayúsculas y un solo espacio entre palabras. */
const normalizarRuta = (texto) => String(texto ?? '').normalize('NFC').replace(/\s+/g, ' ').trim().toUpperCase();

function codigoCliente(valor) {
    const codigo = String(valor ?? '').trim().toUpperCase();
    if (!/^[A-Z0-9]{1,20}$/.test(codigo)) throw new ErrorApp('Código de cliente no válido.', 'CLIENTE_INVALIDO');
    return codigo;
}

async function buscarClientes(texto) {
    const limpio = String(texto ?? '').replace(/\s+/g, ' ').trim();
    if (limpio.length < 2) throw new ErrorApp('Escriba al menos 2 caracteres del nombre o el código.', 'BUSQUEDA_CORTA');
    if (limpio.length > 60) throw new ErrorApp('La búsqueda es demasiado larga.', 'BUSQUEDA_LARGA');
    const filas = await repo.buscarClientes(limpio, LIMITE + 1);
    return {
        clientes: filas.slice(0, LIMITE).map((f) => ({
            codcli: f.codcli, nombre: f.nomcli, direcciones: f.direcciones, sinRuta: f.sin_ruta,
        })),
        hayMas: filas.length > LIMITE,
    };
}

/**
 * Direcciones de un cliente. Con `documento` (atajo desde Despacho/maestro) el cliente sale del documento
 * y se indica cuál de sus direcciones corresponde a la factura (o por qué no se encontró).
 */
async function direccionesDeCliente({ codcli, documento }) {
    let factura = null;
    let codigo = codcli ? codigoCliente(codcli) : null;
    if (documento) {
        const doc = await repo.documentoParaRuta(documento);
        if (!doc) throw new ErrorApp(`No se encontró el documento ${documento}.`, 'NO_ENCONTRADO');
        if (!doc.cod_cli) throw new ErrorApp(`${documento} no tiene código de cliente.`, 'SIN_CLIENTE');
        codigo = codigoCliente(doc.cod_cli);
        factura = { documento: doc.documento, direccion: doc.destino, cliente: doc.cliente, ventanilla: Number(doc.despacho) === 1 };
    }
    if (!codigo) throw new ErrorApp('Indique el cliente.', 'CLIENTE_INVALIDO');

    const filas = await repo.direccionesCliente(codigo);
    if (factura) factura.ruta = resolverRuta(filas.map((f) => ({ ...f, destino: factura.direccion })));
    return {
        codcli: codigo,
        nombre: filas[0]?.nomcli ?? factura?.cliente ?? '',
        generado: new Date().toISOString(),
        direcciones: filas.map((f) => ({
            dirid: f.dirid,
            direccion: f.dirent,
            unica: normalizar(f.dirent) === 'UNICO',
            zona: normalizarRuta(f.zona),
            referencia: normalizarRuta(f.referencia),
            direccionPrincipal: f.dirprin,
        })),
        factura,
    };
}

/** Zonas y referencias ya usadas, normalizadas y sin repetir (para sugerirlas al escribir). */
async function valoresUsados() {
    const { zonas, referencias } = await repo.valoresUsados();
    const limpiar = (lista) => [...new Set(lista.map(normalizarRuta).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es'));
    return { zonas: limpiar(zonas), referencias: limpiar(referencias) };
}

/** Guarda la ruta de una o varias direcciones del cliente en una sola transacción. */
async function guardarRutas({ codcli, cambios, usuario }) {
    const codigo = codigoCliente(codcli);
    if (!Array.isArray(cambios) || !cambios.length) throw new ErrorApp('No hay cambios para guardar.', 'SIN_CAMBIOS');
    if (cambios.length > MAX_CAMBIOS) throw new ErrorApp(`Guarde como máximo ${MAX_CAMBIOS} direcciones a la vez.`, 'DEMASIADOS_CAMBIOS');

    const pedidos = cambios.map((c) => {
        const dirid = Number(c?.dirid);
        if (!Number.isInteger(dirid) || dirid <= 0) throw new ErrorApp('Dirección no válida.', 'DIRECCION_INVALIDA');
        const zona = normalizarRuta(c.zona);
        const referencia = normalizarRuta(c.referencia);
        if (zona.length > 50) throw new ErrorApp('La ruta (zona) no puede pasar de 50 caracteres.', 'ZONA_LARGA');
        if (referencia.length > 250) throw new ErrorApp('La referencia no puede pasar de 250 caracteres.', 'REFERENCIA_LARGA');
        return { dirid, zona, referencia };
    });

    const hechos = await enTransaccion(async (tx) => {
        const actuales = new Map((await repo.direccionesCliente(codigo, { tx })).map((f) => [f.dirid, f]));
        const lista = [];
        for (const p of pedidos) {
            const actual = actuales.get(p.dirid);
            if (!actual) throw new ErrorApp('Una de las direcciones ya no existe para este cliente. Recargue la lista.', 'DIRECCION_NO_ENCONTRADA');
            const antes = { zona: String(actual.zona ?? '').trim(), referencia: String(actual.referencia ?? '').trim() };
            if (antes.zona === p.zona && antes.referencia === p.referencia) continue; // ya estaba así
            const filas = await repo.guardarRuta(tx, { codcli: codigo, ...p });
            if (filas !== 1) throw new ErrorApp('No se pudo guardar la ruta. Intente nuevamente.', 'NO_GUARDADO');
            lista.push({ dirid: p.dirid, direccion: actual.dirent, antes, despues: { zona: p.zona, referencia: p.referencia } });
        }
        return { cliente: actuales.values().next().value?.nomcli ?? '', lista };
    });

    if (hechos.lista.length) {
        await registrarAccion({ accion: 'rutas', usuario, codcli: codigo, cliente: hechos.cliente, cambios: hechos.lista });
    }
    return { codcli: codigo, guardadas: hechos.lista.length };
}

module.exports = { buscarClientes, direccionesDeCliente, valoresUsados, guardarRutas, normalizarRuta };
