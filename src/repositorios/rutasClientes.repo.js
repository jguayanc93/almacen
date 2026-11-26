// SQL de "Rutas de clientes": direcciones de cada cliente (tbl01_api_almacen_rutas) y su ruta
// (zona = ruta, p.ej. NORTE; referencia = lugar, p.ej. LINCE), que un administrador asigna a mano.
const { sql, consulta } = require('../db/ejecutar');
const { textoLike } = require('./seguimiento.repo');

const sinRuta = "ltrim(isnull(zona, '')) = '' and ltrim(isnull(referencia, '')) = ''";

/** Clientes por nombre (o código exacto), con cuántas direcciones tienen y cuántas sin ruta. */
async function buscarClientes(texto, limite) {
    return consulta(`
        select top (@limite) codcli, max(nomcli) as nomcli, count(*) as direcciones,
               sum(case when ${sinRuta} then 1 else 0 end) as sin_ruta
        from tbl01_api_almacen_rutas
        where nomcli like @patron or codcli = @codigo
        group by codcli
        order by max(nomcli)`,
    { patron: [sql.VarChar(100), textoLike(texto)], codigo: [sql.VarChar(20), texto], limite: [sql.Int, limite] });
}

/** Direcciones de un cliente (bloqueadas con UPDLOCK si se pasa tx). */
async function direccionesCliente(codcli, { tx } = {}) {
    const bloqueo = tx ? ' with (updlock, rowlock)' : '';
    return consulta(`
        select codcli, nomcli, dirid, dirent, zona, referencia, dirprin
        from tbl01_api_almacen_rutas${bloqueo}
        where codcli = @codcli
        order by dirid`, { codcli: [sql.VarChar(20), codcli] }, { tx });
}

/** Cliente y dirección de entrega de un documento programado (para el atajo "Asignar ruta"). */
async function documentoParaRuta(documento) {
    const filas = await consulta(`
        select top 1 documento, cod_cli, cliente, destino, despacho
        from tbl01_api_programar
        where documento = @documento
        order by idprogramacion desc`, { documento: [sql.VarChar(255), documento] });
    return filas[0] ?? null;
}

/** Zonas y referencias ya usadas (para sugerirlas y evitar variantes como "SAN  MIGUEL"). */
async function valoresUsados() {
    const [zonas, referencias] = await Promise.all([
        consulta(`select distinct top 300 upper(ltrim(rtrim(zona))) as valor from tbl01_api_almacen_rutas
                  where ltrim(isnull(zona, '')) <> '' order by valor`),
        consulta(`select distinct top 500 upper(ltrim(rtrim(referencia))) as valor from tbl01_api_almacen_rutas
                  where ltrim(isnull(referencia, '')) <> '' order by valor`),
    ]);
    return { zonas: zonas.map((f) => f.valor), referencias: referencias.map((f) => f.valor) };
}

/** Guarda la ruta de una dirección. Devuelve las filas cambiadas (1 si todo bien). */
async function guardarRuta(tx, { codcli, dirid, zona, referencia }) {
    const [fila] = await consulta(`
        update tbl01_api_almacen_rutas set zona = @zona, referencia = @referencia
        where codcli = @codcli and dirid = @dirid;
        select @@rowcount as filas;`, {
        codcli: [sql.VarChar(20), codcli],
        dirid: [sql.Int, dirid],
        zona: [sql.VarChar(50), zona],
        referencia: [sql.VarChar(250), referencia],
    }, { tx });
    return fila.filas;
}

module.exports = { buscarClientes, direccionesCliente, documentoParaRuta, valoresUsados, guardarRuta };
