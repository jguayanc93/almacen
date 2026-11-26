const express = require('express')
const {createServer} = require('node:http');
const {config,Connection,Request,TYPES} = require('./conexion/cadena')
const path = require('node:path');
const fs = require('fs')
const {Server} = require('socket.io')
const {mostrar_mensaje} = require('./documentos_atender')
const {obtenerpromesa_contador,obtenerpromesa_contador_consulta} = require('./documentos_nuevos');
const {documento_estado_piking,obtenerpromesa_pick,obtenerpromesa_pick_consulta,obtenerpromesa_pick_consulta_nivel2,obtenerpromesa_pick_consulta_nivel3} = require('./documento_estado_piking')
const {documento_estado_checking,obtenerpromesa_check,obtenerpromesa_check_consulta,obtenerpromesa_check_consulta2,obtenerpromesa_check_consulta3,obtenerpromesa_check_consulta4,obtenerpromesa_check_consulta5} = require('./documento_estado_checking')
const {obtenerpromesa_zona,obtenerpromesa_zona_consulta,obtenerpromesa_zona_consulta2,obtenerpromesa_zona_consulta3} = require('./zona_documentos')
const {obtenerpromesa_impresion,obtenerpromesa_impresion_consulta,documento_estado_impreso,leer_file,br_generador,obtenerpromesa_factura_datos,obtenerpromesa_factura_datos_consulta,obtenerpromesa_factura_datos_consulta2,ultimobuffer,generarpdfnuevo,generarpdfultimointento,generatepdf2,mandar_archivo,emitir_documento} = require('./documento_estado_impreso')/////MODIFICAR ESTA FUNCION DE IMPRESION
const {documento_estado_confirmado,obtenerpromesa_confirmar,obtenerpromesa_confirmar_consulta,obtenerpromesa_confirmar_consulta_nivel2} = require('./documento_estado_confirmado')
const {obtenerpromesa_usuario,obtenerpromesa_usuario_consulta} = require('./documentos_receptor')////REEMPLAZADO POR ENTRADA DE USUARIOS
const {autenticador} = require('./documentos_receptor2')////AUNTENTICADOR FUNCION MIDDLEWARE
// const {nuevos_documentos_dinamicosmm} = require('./documentos_receptor3')////YA NO VALE
const {obtenerpromesa_items, obtenerpromesa_items_consulta} = require('./documento_informacion')
const {obtenerpromesa_destino,obtenerpromesa_destino_consulta} = require('./documento_destino')
const {ventanilla_registros,obtenerpromesa_ventanilla,obtenerpromesa_ventanilla_consulta} = require('./ventanilla_documentos_nuevos')
const {obtenerpromesa_principal,obtenerpromesa_principal_consulta} = require('./local_provincia_documentos_nuevos')
const {obtenerpromesa_mym,obtenerpromesa_mym_consulta} = require('./local_provincia_documentos_nuevos2')
const {despacho_registros,obtenerpromesa_despacho,obtenerpromesa_despacho_consulta,obtenerpromesa_despacho_consulta2,obtenerpromesa_despacho_consulta3} = require('./despacho_documentos_nuevos')
const {obtenerpromesa_check2,obtenerpromesa_check2_consulta,obtenerpromesa_check2_consulta2} = require('./documento_estado_check2');
const {obtenerpromesa_embalado,obtenerpromesa_embalado_consulta} = require('./documento_estado_embalado');
const cuartos = require('./rango_zonas');
///////espacio para separar las funciones repetitivas
const {zonas_limpiador} = require('./funciones/limpiador')
const {nueva_zone} = require('./funciones/new_zone')
/////////espacio para separar las funciones de los operarios
const {almventanilla} = require('./funciones/ventanilla/ventanilla')
const {almventanilla_filtrado} = require('./funciones/unico_documento/documento_filtrar')
const {zona_filtrado_documento} = require('./funciones/unico_documento/zona_filtrar')
const {despacho_filtrado} = require('./funciones/unico_documento/despacho_filtrar')
const {almprincipal} = require('./funciones/principal/principal')
const {almmym} = require('./funciones/mym/mym')
const {zonaseleccion} = require('./funciones/zonas/zona')
const {desempaquetador,desempaquetador_despacho} = require('./desempaquetador')
const {obtenerpromesa_cliente,obtenerpromesa_cliente_consulta,obtenerpromesa_ruta_consulta,obtenerpromesa_guardar_ruta_consulta} = require('./buscar_clientes_ruta')
// const {obtenerpromesa_tiempo} = require('./buscar_factura_tiempo')

const app=express();
const server=createServer(app);
// const io = new Server(server)
const io = new Server(server,{
    connectionStateRecovery:{}
});
const {puerto} = require('./src/config/env');
const port=puerto;

app.use('/',express.static(path.join(__dirname,"cuerpo")))

////VERSION NUEVA (v2): convive con la actual en /v2 y en el namespace /v2 de socket.io
const {registrarV2} = require('./src/sockets/v2');
app.use('/v2',express.static(path.join(__dirname,"public")))
////librería de código de barras para la hoja de picking (se imprime desde el navegador)
app.use('/v2/vendor/jsbarcode',express.static(path.join(__dirname,"node_modules","jsbarcode","dist")))
registrarV2(io);

io.on('connection',(socket)=>{
    /////CAMBIAR ESTO POR UNA FUNCION DE VERIFICACION MAÑANA
    socket.use(async ([event,...args],next)=>{ autenticador(event,args,next); })

    socket.on('disconnect',(razon)=>{
        ////FALTA LOGICA DESCONECTADO NO OLVIDAR
    })
    // socket.on('trae zone',async()=>{
    //     try{
    //         console.log(socket.rooms);
    //         let paquete="";
    //         socket.rooms.forEach((zone)=>{
    //             let cuartos=['ZONA Z1','ZONA Z2','ZONA Z3','ZONA desconocido','ZONA VENTANILLA','ZONA PRINCIPAL','ZONA MYM','ZONA DESPACHO'];
    //             if(cuartos.includes(zone)) paquete=zone;
    //         })
    //         socket.emit('zone traido',paquete);
    //     }
    //     catch(err){console.log(err)}
    // })
    ////CONTADOR DE REGISTROS
    socket.on('registros fecha',async (msg)=>{
        try{
            const primera_llamada=await obtenerpromesa_contador();
            const segunda_llamada=await obtenerpromesa_contador_consulta(primera_llamada,socket,msg);
        }
        catch(err){console.log(err)}
    })
    ////MASTER DE VENTANILLA
    /////////ERROR AL ENTRAR A VENTANILLA PORQUE NO SABE QUE USUARIO A SIDO SOLO LE PASARON EL VALOR DE 0
    socket.on('ventanilla',async (alm,salida)=>{
        //////FALTA AGREGAR LA VALIDES DEL USUARIO AL RECIBIR SUS PARAMETROS
        try{
            const observador=await zonas_limpiador(socket);
            const grupo=await nueva_zone(socket,"VENTANILLA");
            console.log(grupo);
            await almventanilla(socket,alm,salida);
        }
        catch(err){console.log(err)}

    })
    /////MASTER DE LOCAL-PROVINCIA
    socket.on('almacen principal',async (alm,salida)=>{
        try{
            const observador=await zonas_limpiador(socket);
            const grupo=await nueva_zone(socket,"PRINCIPAL");
            console.log(grupo);
            await almprincipal(socket,alm,salida);
        }
        catch(err){console.log(err)};
    })

    socket.on('almacen mym',async (alm,salida)=>{
        
        try{
            const observador=await zonas_limpiador(socket);
            const grupo=await nueva_zone(socket,"MYM");
            console.log(grupo);
            // disparo=setInterval(almmym,2000,socket,alm);
            await almmym(socket,alm,salida);
        }
        catch(err){console.log(err)}
        
    })

    socket.on('despacho',async (alm,salida)=>{
        // socket.join("ZONA DESPACHO");
        try{
            const observador=await zonas_limpiador(socket);
            const grupo=await nueva_zone(socket,"DESPACHO");
            await despachop(socket,alm,salida);
        }
        catch(err){console.log(err)}

        async function despachop(socket,alm,salida){
            try{
                const primera_llamada=await obtenerpromesa_despacho();
                const segunda_llamada=await obtenerpromesa_despacho_consulta(primera_llamada,socket,alm,salida);
                
                const tercera_llamada=await obtenerpromesa_despacho();
                const cuarta_llamada=await obtenerpromesa_despacho_consulta2(tercera_llamada,socket,alm,salida);

                const quinta_llamada=await obtenerpromesa_despacho();
                const sexta_llamada=await obtenerpromesa_despacho_consulta3(quinta_llamada,socket,alm,salida);
            }
            catch(error){ console.log(error);}
        }
    })
    //////////////NO TE OLVIDES VALIDAR LA ZONAS Y EL CAMBIO ENTRE OPCIONES PORQE PODRIA ROMPER LA CONEXION

    socket.on('cambio zona',async (zona,general)=>{

        try{
            const observador=await zonas_limpiador(socket);
            const grupo=await nueva_zone(socket,zona);
            // await zonas(socket,zona);
            await zonaseleccion(socket,zona);
        }
        catch(err){
            console.log(err);
        }
    })
    ////RECUPERAR INFORMACION SEGUN EL ESTADO DEL DOCUMENTO Y PODRIA MOSTRAR DIFERENTE INFORMACION SEGUN AVANSE
    socket.on('pedir items',async (ndoc)=>{
        try{
            const primera_llamada=await obtenerpromesa_items();
            const segunda_llamada=await obtenerpromesa_items_consulta(primera_llamada,socket,ndoc);
        }
        catch(err){console.log(err)}
    })

    socket.on('pedir destinos',async (ndoc)=>{
        try{
            const primera_llamada=await obtenerpromesa_destino();
            const segunda_llamada=await obtenerpromesa_destino_consulta(primera_llamada,socket,ndoc);
        }
        catch(err){console.log(err)}
    })

    socket.on('estado impreso',async (ndoc,zona,user)=>{
        try{
            /////////PARTE PARA SACAR EL USUARIO ACEPTADO
            const llamada=await obtenerpromesa_usuario();
            const persona=await obtenerpromesa_usuario_consulta(llamada,user);
            ///////////////////////////
            const primera_llamada=await obtenerpromesa_impresion();
            const segunda_llamada=await obtenerpromesa_impresion_consulta(primera_llamada,io,socket,ndoc,zona,persona);
            const tercera_llamada=await leer_file();//////LECTURA SOLO PARA REVISAR EL CONTENIDO VACIO
            const cuarta_llamada=await br_generador(ndoc);///GENERAR EL CODIGO BARRAS
            const quinta_llamada=await obtenerpromesa_factura_datos();////LLAMADA DE CONEXION PARA LOS DATOS DE LA FACTURA
            const sexta_llamada=await obtenerpromesa_factura_datos_consulta(quinta_llamada,ndoc,tercera_llamada,cuarta_llamada);
            const setima_llamada=await obtenerpromesa_factura_datos()////LLAMADA DE CONEXION PARA LOS DATOS DE LA FACTURA SEGUNDA PARTE
            const terminar_consulta2=await obtenerpromesa_factura_datos_consulta2(setima_llamada,ndoc,sexta_llamada);
            ////LLAMADA DE GENERACION DE PDF POR 1 INSTANTE
            // const octava_llamada=await generarpdfnuevo(socket,terminar_consulta2,ndoc);///LLAMADA DE GENERACION DE PDF NUEVO METODO EN PRUEVA
            //const octava_llamada=await generarpdfultimointento(socket,terminar_consulta2,ndoc);///LLAMADA DE GENERACION DE PDF NUEVO METODO EN PRUEVA
            const colgar_llamada=await ultimobuffer(terminar_consulta2)
            await emitir_documento(socket,colgar_llamada,ndoc);
        }
        catch(error){ console.log(error);}
        
    })

    socket.on('estado pick',async (ndoc,cantidad,zona,user)=>{
        /////AGREGAR LOGICA PARA COMPROBAR EL USUARIO ANTES DEL PROCEDIMIENTO
        try{
            /////////PARTE PARA SACAR EL USUARIO ACEPTADO
            const llamada=await obtenerpromesa_usuario();
            const persona=await obtenerpromesa_usuario_consulta(llamada,user);
            ///////////////////////////
            const primera_llamada=await obtenerpromesa_pick();
            const segunda_llamada=await obtenerpromesa_pick_consulta(primera_llamada,ndoc,zona,persona);
            const tercera_llamada=await obtenerpromesa_pick();
            const cuarta_llamada=await obtenerpromesa_pick_consulta_nivel2(tercera_llamada,io,ndoc,zona,user);
            const quinta_llamada=await obtenerpromesa_pick();
            const sexta_llamada=await obtenerpromesa_pick_consulta_nivel3(quinta_llamada,io,ndoc,zona,user);
        }
        catch(err){console.log(err)}
    })

    socket.on('estado confirmado',async (ndoc,cantidad,zona)=>{
        try{
            const primera_llamada=await obtenerpromesa_confirmar();
            const segunda_llamada=await obtenerpromesa_confirmar_consulta(primera_llamada,ndoc,zona);
            const tercera_llamada=await obtenerpromesa_confirmar();
            const cuarta_llamada=await obtenerpromesa_confirmar_consulta_nivel2(tercera_llamada,io,socket,ndoc,cantidad,zona);
            console.log(cuarta_llamada);
        }
        catch(err){console.log(err)}
    })

    socket.on('estado checking',async (ndoc,zonas,despacho,user,identificador_maestro)=>{
        try{
            /////////PARTE PARA SACAR EL USUARIO ACEPTADO
            const llamada=await obtenerpromesa_usuario();
            const persona=await obtenerpromesa_usuario_consulta(llamada,user);
            ///////////////////////////
            /////CONSULTA PARA PASAR EL PICKING A ESTADO 2 EN TODAS SUS ZONAS POSIBLES
            const primera_llamada=await obtenerpromesa_check();///ABRIR CONEXION
            const segunda_llamada=await obtenerpromesa_check_consulta(primera_llamada,ndoc,zonas,despacho,user);
            console.log(segunda_llamada);
            /////CONSULTA PARA CONFIRMAR EL CHECK EN SU RESPECTIVA TABLA
            const tercera_llamada=await obtenerpromesa_check();///ABRIR CONEXION
            const cuarta_llamada=await obtenerpromesa_check_consulta2(tercera_llamada,ndoc,zonas,despacho,persona,identificador_maestro);
            console.log(cuarta_llamada);
            /////CONSULTA PARA CONFIRMAR EL CHECK EN LA TABLA MAESTRO GENERAL
            const quinta_llamada=await obtenerpromesa_check();
            const sexta_llamada=await obtenerpromesa_check_consulta3(quinta_llamada,ndoc);
            console.log(sexta_llamada);
            /////CONSULTA REFRESCAR LOS PICKING Y KITAR LOS NUEVOS CHEKING
            /////DESDE AQUI SE MALOGRA CORREGIR EL ENVIO A LOS MASTERS DE PROCEDENCIA
            const setima_llamada=await obtenerpromesa_check();
            const octava_llamada=await obtenerpromesa_check_consulta4(setima_llamada,io,socket,ndoc,zonas,despacho,user);
            console.log(octava_llamada);
            /////CONSULTA PARA MANDAR A DESPACHO LUEGO DE TERMINAR SU COMPLETO PROCESO
            const novena_llamada=await obtenerpromesa_check();
            const decima_llamada=await obtenerpromesa_check_consulta5(novena_llamada,io,socket,ndoc,zonas,despacho,user);
            console.log(decima_llamada);
        }
        catch(err){console.log(err)}
    })

    socket.on('despacho check',async (ndoc,alm,salida,user)=>{
        try{
            /////////PARTE PARA SACAR EL USUARIO ACEPTADO
            const llamada=await obtenerpromesa_usuario();
            const persona=await obtenerpromesa_usuario_consulta(llamada,user);
            ///////////////////////////
            const primera_llamada=await obtenerpromesa_check2();
            const segunda_llamada=await obtenerpromesa_check2_consulta(primera_llamada,io,ndoc,alm,salida,persona);
            const tercera_llamada=await obtenerpromesa_check2();
            const cuarta_llamada=await obtenerpromesa_check2_consulta2(tercera_llamada,io,ndoc,alm,salida,user);
        }
        catch(err){console.log(err)}
    })

    socket.on('despacho embalar',async (ndoc,alm,salida,user)=>{
        try{
            /////////PARTE PARA SACAR EL USUARIO ACEPTADO
            const llamada=await obtenerpromesa_usuario();
            const persona=await obtenerpromesa_usuario_consulta(llamada,user);
            ///////////////////////////
            const primera_llamada=await obtenerpromesa_embalado();
            const segunda_llamada=await obtenerpromesa_embalado_consulta(primera_llamada,io,ndoc,persona,alm,salida);
        }
        catch(err){console.log(err)}
    })
    //////evento unico para mostrar solo 1 documento en las tablas maestro
    socket.on('filtrar maestro',async (alm,paquete)=>{
        try{
            const observador=await zonas_limpiador(socket);
            const grupo=await nueva_zone(socket,"DOCUMENTO");
            const contenido=await desempaquetador(paquete);
            await almventanilla_filtrado(socket,alm,contenido[0],contenido[1]);
            // const segunda_llamada=await obtenerpromesa_contador_consulta(primera_llamada,socket,'cuentalos');
        }
        catch(err){console.log(err)}
    })
    socket.on('filtrar zona',async (zona,paquete)=>{
        try{
            const observador=await zonas_limpiador(socket);
            const grupo=await nueva_zone(socket,"DOCUMENTO");
            const contenido=await desempaquetador(paquete);
            await zona_filtrado_documento(socket,zona,contenido[0],contenido[1]);
            // const segunda_llamada=await obtenerpromesa_contador_consulta(primera_llamada,socket,'cuentalos');
        }
        catch(err){console.log(err)}
    })
    socket.on('filtrar despacho',async (alm,doc_salida)=>{
        try{
            ////tengo q segmentar el documento para sacar salida y documento
            // const [salida, ndoc] = doc_salida.split('/');
            const observador=await zonas_limpiador(socket);
            const grupo=await nueva_zone(socket,"DOCUMENTO");
            const contenido=await desempaquetador_despacho(doc_salida);
            await despacho_filtrado(socket,alm,contenido[0],contenido[1],contenido[2]);
        }
        catch(err){console.log(err)}
    })
    
    ////////temporal luego mover a otro directorio
    socket.on('buscar_clientes',async (data,callback)=>{
        try{
            const bservador=await zonas_limpiador(socket);
            // const grupo=await nueva_zone(socket,"RUTAS")
            // await crear_buscador(data);
            const llamada=await obtenerpromesa_cliente();
            const respuesta=await obtenerpromesa_cliente_consulta(llamada,data.termino);
            callback({
                success:true,
                clientes:respuesta
            });
        }
        catch(err){
            console.log(err)
            callback({
                success:false,
                clientes:[]
            })
        }
    })

    socket.on('cliente_confirmado_ruta',async (cliente,callback)=>{
        try{
            const bservador=await zonas_limpiador(socket);
            // const grupo=await nueva_zone(socket,"RUTAS")
            const llamada=await obtenerpromesa_cliente();
            const respuesta=await obtenerpromesa_ruta_consulta(llamada,cliente.codigo);
            callback({
                success:true,
                exito:respuesta
            });
        }
        catch(err){
            console.log(err)
            callback({success:false,exito:[]})
        }
    })

    socket.on('guardar_destino',async (data,callback)=>{
        try{
            const bservador=await zonas_limpiador(socket);
            const llamada=await obtenerpromesa_cliente();
            const respuesta=await obtenerpromesa_guardar_ruta_consulta(llamada,data.datos);
            callback({
                success:true,
                exito:respuesta
            });
        }
        catch(err){
            console.log(err)
            callback({success:false,exito:[]})
        }
    })

    // socket.on('factura_tiempos',async (ndoc,callback)=>{
    //     try{
    //         const llamada=await obtenerpromesa_usuario();
    //         const respuesta=await obtenerpromesa_factura_tiempos_consulta(llamada,ndoc);
    //         callback({
    //             success:true,
    //             exito:respuesta
    //         });
    //     }
    //     catch(err){
    //         console.log(err)
    //         callback({success:false,exito:[]})
    //     }
    // })
})

server.listen(port,()=>{console.log(`server levantado en http://localhost:${port}`)})