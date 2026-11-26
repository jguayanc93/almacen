// Ruta de entrega de un documento según tbl01_api_almacen_rutas.
//
// La tabla guarda las direcciones de cada cliente; un administrador les asigna a mano una `zona`
// (la ruta, p.ej. NORTE) y una `referencia` (lugar, p.ej. LINCE). Una factura se relaciona con su
// ruta por cliente + dirección de entrega:
//   - si el cliente tiene una sola fila con dirección "unico", esa ruta vale para cualquier factura;
//   - si no, se busca la dirección igual a la de la factura (sin distinguir mayúsculas, tildes ni espacios);
//   - si no hay igual, se acepta una sola dirección que empiece igual (direcciones recortadas).
// Si no se encuentra o no tiene zona asignada, la ruta queda "sin asignar" con el motivo.

const MIN_PARA_PARECIDO = 30;

function normalizar(texto) {
    return String(texto ?? '')
        .normalize('NFD').replace(/[̀-ͯ]/g, '')
        .toUpperCase()
        .replace(/\s+/g, ' ')
        .replace(/[\s.,;:-]+$/, '')
        .trim();
}

const limpiar = (texto) => String(texto ?? '').replace(/\s+/g, ' ').trim();

/**
 * @param {Array<{destino, dirent, zona, referencia, dirid?}>} filas direcciones del cliente (todas con el mismo destino)
 * @returns {{ asignada: true, zona: string, referencia: string, dirid? } | { asignada: false, motivo: string, dirid? }}
 *   dirid: la dirección registrada que corresponde a la factura (si se encontró y la fila lo trae)
 */
function resolverRuta(filas) {
    if (!filas || filas.length === 0) {
        return { asignada: false, motivo: 'El cliente no tiene direcciones registradas en rutas.' };
    }

    let elegida = null;
    if (filas.length === 1 && normalizar(filas[0].dirent) === 'UNICO') {
        elegida = filas[0];
    } else {
        const destino = normalizar(filas[0].destino);
        elegida = filas.find((f) => normalizar(f.dirent) === destino) ?? null;
        if (!elegida && destino.length >= MIN_PARA_PARECIDO) {
            const parecidas = filas.filter((f) => {
                const direccion = normalizar(f.dirent);
                return direccion.length >= MIN_PARA_PARECIDO
                    && (direccion.startsWith(destino) || destino.startsWith(direccion));
            });
            if (parecidas.length === 1) elegida = parecidas[0];
        }
    }

    if (!elegida) {
        return { asignada: false, motivo: 'La dirección de la factura no está registrada en las rutas del cliente.' };
    }
    const zona = limpiar(elegida.zona);
    const referencia = limpiar(elegida.referencia);
    const direccion = elegida.dirid != null ? { dirid: elegida.dirid } : {};
    if (!zona && !referencia) {
        return { asignada: false, motivo: 'La dirección está registrada, pero aún no tiene ruta asignada.', ...direccion };
    }
    return { asignada: true, zona, referencia, ...direccion };
}

/** Agrupa las filas de rutas por documento: Map<documento, filas[]>. */
function rutasPorDocumento(filas) {
    const mapa = new Map();
    for (const fila of filas) {
        if (!mapa.has(fila.documento)) mapa.set(fila.documento, []);
        mapa.get(fila.documento).push(fila);
    }
    return mapa;
}

module.exports = { resolverRuta, rutasPorDocumento, normalizar };
