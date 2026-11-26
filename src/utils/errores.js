// Errores "esperados" que se pueden mostrar tal cual al operario (cualquier otro error se oculta).
class ErrorApp extends Error {
    constructor(mensaje, codigo = 'ERROR_APP') {
        super(mensaje);
        this.name = 'ErrorApp';
        this.codigo = codigo;
    }
}

/** Un documento retirado (factura anulada) ya no se trabaja en ninguna pantalla. */
function errorRetirado(documento) {
    return new ErrorApp(`${documento} fue retirado (factura anulada): ya no se trabaja.`, 'RETIRADO');
}

module.exports = { ErrorApp, errorRetirado };
