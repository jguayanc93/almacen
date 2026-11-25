const {Request,TYPES} = require('../../conexion/cadena')

function ventanilla_registro_unico(resolve,reject,conexion,socket,alm,tipo,contenido){
    
    // let caracter=`%${contenido}%`;
    let sp_sql="jc_documento_filtrado_maestro";
    let consulta = new Request(sp_sql,(err,rowCount,rows)=>{
        if(err){
            conexion.close();
            reject(err);
        }
        else{
            conexion.close();
            if(rows.length==0){
                socket.emit('ventanilla mestro nuevos',{});
                resolve('ventanilla registros nuevos enviados');
            }
            else{
                let respuesta=[];
                let respuesta2={};
                let contador=0;
                rows.forEach(fila=>{
                    let tmp={};
                    fila.map(data=>{
                        if(contador>=fila.length) contador=0;
                        typeof data.value=='string' ? tmp[contador]=data.value.trim() : tmp[contador]=data.value;
                        contador++;
                    })
                    respuesta.push(tmp);
                });
                Object.assign(respuesta2,respuesta);                
                // socket.emit('ventanilla mestro nuevos',respuesta2);
                socket.emit('ventanilla mestro nuevos',respuesta2);
                resolve('ventanilla registros nuevos enviados');
            }
        }
    })
    consulta.addParameter('despacho', TYPES.Int,alm);
    consulta.addParameter('mostrar', TYPES.VarChar,'nuevos');
    consulta.addParameter('tipo', TYPES.VarChar,tipo);
    consulta.addParameter('contenido', TYPES.VarChar,contenido);
    // consulta.addParameter('documento', TYPES.VarChar,ndoc);
    conexion.callProcedure(consulta);
}

module.exports={ventanilla_registro_unico}