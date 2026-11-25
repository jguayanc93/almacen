// Construcción de elementos sin innerHTML: los textos siempre se insertan como texto (evita XSS).
//   el('button', { class: 'btn-primario', onclick: fn }, 'Guardar')
export function el(etiqueta, atributos = {}, ...hijos) {
    const nodo = document.createElement(etiqueta);
    for (const [clave, valor] of Object.entries(atributos ?? {})) {
        if (valor === null || valor === undefined || valor === false) continue;
        if (clave.startsWith('on') && typeof valor === 'function') {
            nodo.addEventListener(clave.slice(2), valor);
        } else if (clave === 'class') {
            nodo.className = valor;
        } else if (clave === 'dataset') {
            Object.assign(nodo.dataset, valor);
        } else {
            nodo.setAttribute(clave, valor === true ? '' : String(valor));
        }
    }
    agregar(nodo, hijos);
    return nodo;
}

function agregar(nodo, hijos) {
    for (const hijo of hijos.flat(Infinity)) {
        if (hijo === null || hijo === undefined || hijo === false) continue;
        nodo.append(hijo instanceof Node ? hijo : document.createTextNode(String(hijo)));
    }
}

/** Reemplaza todo el contenido de un nodo. */
export function vaciar(nodo, ...hijos) {
    nodo.replaceChildren();
    agregar(nodo, hijos);
    return nodo;
}
