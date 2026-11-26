// Registro de acciones administrativas: quién retiró un documento, cambió una salida, asignó rutas o
// registró/modificó/eliminó usuarios, cuándo y por qué.
//
// No hay tabla para esto (las tablas no se modifican): se guarda una línea JSON por acción en un
// archivo del servidor (registros/administracion.log, ver REGISTRO_ADMINISTRACION en .env.example).
// Nunca se registran claves.
const fs = require('node:fs/promises');
const path = require('node:path');
const { archivoRegistroAdmin } = require('../config/env');

/**
 * @param {{ accion: string, usuario: string, documento?: string, [clave: string]: any }} entrada
 * Si el archivo no se puede escribir se avisa en el log del servidor; la acción ya hecha no se deshace.
 */
async function registrarAccion(entrada) {
    const linea = JSON.stringify({ fecha: new Date().toISOString(), ...entrada });
    try {
        await fs.mkdir(path.dirname(archivoRegistroAdmin), { recursive: true });
        await fs.appendFile(archivoRegistroAdmin, `${linea}\n`, 'utf8');
    } catch (err) {
        console.error('[v2] no se pudo escribir el registro de administración:', err.message, linea);
    }
}

/** Acciones registradas sobre un documento, de la más antigua a la más reciente. */
async function accionesDeDocumento(documento) {
    let texto;
    try {
        texto = await fs.readFile(archivoRegistroAdmin, 'utf8');
    } catch (err) {
        if (err.code === 'ENOENT') return [];
        throw err;
    }
    const acciones = [];
    for (const linea of texto.split('\n')) {
        if (!linea.includes(documento)) continue; // descarte rápido antes de interpretar
        try {
            const entrada = JSON.parse(linea);
            if (entrada.documento === documento) acciones.push(entrada);
        } catch {
            // línea incompleta (p.ej. corte de luz al escribir): se ignora
        }
    }
    return acciones;
}

module.exports = { registrarAccion, accionesDeDocumento };
