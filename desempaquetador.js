
////SEGURIDAD: los SP jc_documento_filtrado_maestro / _zonas / _despacho arman SQL dinamico pegando
////el texto de busqueda entre comillas (riesgo de inyeccion SQL) y los SP no se pueden modificar.
////Por eso aqui solo se deja pasar texto seguro:
////  - factura: solo el formato de documento (ej. F009-0605294)
////  - cliente: letras, numeros y signos comunes; cualquier otro caracter (como la comilla ') se cambia
////    por "_", que en LIKE vale por "un caracter cualquiera": D'ONOFRIO se sigue encontrando
const FORMATO_FACTURA = /^[A-Za-z][A-Za-z0-9]{3}-\d{7}$/;
const NO_PERMITIDOS_CLIENTE = /[^A-Za-z0-9ÑñÁÉÍÓÚáéíóúÜü .,&\-\/()]/g;
const LARGO_MAXIMO = 30; ////@contenido es varchar(30) en los SP

function texto_seguro(tipo,texto){
    const valor = texto.trim();
    if(tipo==='factura'){
        if(!FORMATO_FACTURA.test(valor)) throw new Error('busqueda rechazada: la factura no tiene un formato valido');
        return valor;
    }
    const cliente = valor.replace(NO_PERMITIDOS_CLIENTE,'_').slice(0,LARGO_MAXIMO);
    if(cliente.replace(/_/g,'').trim()==='') throw new Error('busqueda rechazada: texto de cliente vacio');
    return cliente;
}

function desempaquetador(paquete){
    return new Promise((resolve,reject)=>{
        try{
            if(typeof paquete!=='string') throw new Error('busqueda rechazada: paquete invalido');
            if(paquete.startsWith("(F)")) return resolve(["factura",texto_seguro('factura',paquete.slice(3))]);
            if(paquete.startsWith("(C)")) return resolve(["cliente",texto_seguro('cliente',paquete.slice(3))]);
            ////antes la promesa quedaba colgada si no empezaba con (F) o (C)
            throw new Error('busqueda rechazada: tipo de busqueda desconocido');
        }
        catch(err){ reject(err); }
    })
}

function desempaquetador_despacho(paquete){
    return new Promise((resolve,reject)=>{
        try{
            if(typeof paquete!=='string') throw new Error('busqueda rechazada: paquete invalido');
            ////formato: (F)|(C) + salida (1 caracter) + texto
            const salida = paquete.slice(3,4);
            if(paquete.startsWith("(F)")) return resolve(["factura",texto_seguro('factura',paquete.slice(4)),salida]);
            if(paquete.startsWith("(C)")) return resolve(["cliente",texto_seguro('cliente',paquete.slice(4)),salida]);
            throw new Error('busqueda rechazada: tipo de busqueda desconocido');
        }
        catch(err){ reject(err); }
    })
}

module.exports={desempaquetador, desempaquetador_despacho}
