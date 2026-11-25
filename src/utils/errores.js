// Errores "esperados" que se pueden mostrar tal cual al operario (cualquier otro error se oculta).
class ErrorApp extends Error {
    constructor(mensaje, codigo = 'ERROR_APP') {
        super(mensaje);
        this.name = 'ErrorApp';
        this.codigo = codigo;
    }
}

module.exports = { ErrorApp };
