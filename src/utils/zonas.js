// Zonas de picking.
//
// Las tablas guardan el avance de cada documento en 4 "casillas" fijas (z1, z2, z3, desconocido).
// Los nombres de columna salen de esta lista cerrada (nunca de lo que envía el navegador), por eso
// se pueden usar al armar el texto SQL.
const { ErrorApp } = require('./errores');

const CASILLAS = {
    z1: { sp: 'Z1', bandera: 'zone1', imp: 'z1_imp', pick: 'z1_pick', conf: 'z1_conf', usr: 'z1_usr', mapa: 'Z1', nombre: 'Zona 1' },
    z2: { sp: 'Z2', bandera: 'zone2', imp: 'z2_imp', pick: 'z2_pick', conf: 'z2_conf', usr: 'z2_usr', mapa: 'Z2', nombre: 'Zona 2' },
    z3: { sp: 'Z3', bandera: 'zone3', imp: 'z3_imp', pick: 'z3_pick', conf: 'z3_conf', usr: 'z3_usr', mapa: 'Z3', nombre: 'Zona 3' },
    desconocido: {
        sp: 'desconocido', bandera: 'desconocido', imp: 'desconocido_imp', pick: 'desconocido_pick',
        conf: 'desconocido_conf', usr: 'desconocido_usr', mapa: '', nombre: 'Desconocido',
    },
};
const NOMBRES_CASILLAS = Object.keys(CASILLAS);

// Pantallas de zona.
//  - Principal: una pantalla por casilla, solo documentos del almacén 01.
//  - M&M (almacén prestado con zonas físicas propias): "Zona única". Sus documentos traen casillas del
//    Principal (el mapa producto→zona no distingue almacén), así que cada acción se aplica a todas las
//    casillas que tenga el documento y la hoja lista todos sus artículos.
const PANTALLAS_ZONA = {
    z1: { almacen: '01', casillas: ['z1'], titulo: 'Zona 1' },
    z2: { almacen: '01', casillas: ['z2'], titulo: 'Zona 2' },
    z3: { almacen: '01', casillas: ['z3'], titulo: 'Zona 3' },
    desconocido: { almacen: '01', casillas: ['desconocido'], titulo: 'Desconocido' },
    mym: { almacen: '08', casillas: null, titulo: 'M&M · Zona única' },
};

function pantallaZona(zona) {
    const pantalla = PANTALLAS_ZONA[zona];
    if (!pantalla) throw new ErrorApp('Zona no válida.', 'ZONA_INVALIDA');
    return { id: zona, ...pantalla };
}

/** Casillas del documento que corresponden a la pantalla (las que tiene marcadas el documento). */
function casillasEnPantalla(pantalla, documento) {
    const candidatas = pantalla.casillas ?? NOMBRES_CASILLAS;
    return candidatas.filter((c) => Number(documento.casillas[c].marcada) === 1);
}

module.exports = { CASILLAS, NOMBRES_CASILLAS, PANTALLAS_ZONA, pantallaZona, casillasEnPantalla };
