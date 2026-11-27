// Hoja de picking: lo que hay que recoger en una zona, con código de barras del documento.
//
// Ocupa como MÁXIMO MEDIA HOJA A4 (la mitad de arriba) y entra con hasta 25 artículos, el máximo de una
// factura del ERP. La letra del listado se ajusta sola: se usa la más grande con la que la hoja entra en
// media A4 (pocos artículos → letra grande; 25 → letra chica). Si con la letra más chica aún no entrara
// (descripciones muy largas), la descripción se corta en una línea. Si alguna vez llegaran más de 25
// artículos, siguen en otra media hoja.
//
// Se arma en un iframe oculto con estilos de impresión propios y se abre el diálogo de impresión del
// navegador (desde ahí también se puede "Guardar como PDF"). No necesita nada instalado en el servidor.
//   await imprimirHoja(hoja)   // hoja = respuesta de 'zona:imprimir' o 'zona:reimprimir'
import { el } from '../dom.js';

const URL_JSBARCODE = new URL('../../vendor/jsbarcode/JsBarcode.all.min.js', import.meta.url).href;

// Media A4 = 148,5 mm de alto. La página no tiene margen (así el navegador no agrega fecha, título ni
// dirección arriba y abajo): los márgenes van dentro de la hoja. Se dejan 3,5 mm libres antes de la mitad.
const ALTO_MAXIMO_MM = 148.5 - 3.5;
const MAXIMO_ARTICULOS = 25;
const LETRAS_PT = [10, 9.5, 9, 8.5, 8, 7.5, 7, 6.5]; // listado: de la más grande a la más chica
const MM_POR_PX = 25.4 / 96;

const ESTILOS = `
@page { size: A4 portrait; margin: 0; }
* { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
html, body { margin: 0; padding: 0; }
body { color: #000; font: 8pt "Segoe UI", Arial, sans-serif; }
.hoja { width: 210mm; padding: 6mm 8mm 0; }
.hoja + .hoja { break-before: page; }
.cabecera { display: flex; justify-content: space-between; align-items: flex-start; gap: 5mm; padding-bottom: 1.5mm; border-bottom: 1.5pt solid #000; }
.principal { flex: 1; min-width: 0; }
.linea-zona { display: flex; align-items: baseline; flex-wrap: wrap; gap: 0 2.5mm; }
.titulo { font-size: 6.5pt; letter-spacing: .12em; text-transform: uppercase; }
.etiqueta { padding: 0 1.5mm; border: 1pt solid #000; font-size: 7pt; font-weight: 700; letter-spacing: .04em; }
.zona { font-size: 15pt; font-weight: 700; line-height: 1.1; }
.cliente { font-size: 9.5pt; font-weight: 600; line-height: 1.2; }
.datos { display: flex; flex-wrap: wrap; gap: 0 5mm; margin-top: .6mm; font-size: 8pt; line-height: 1.25; }
.datos span { margin-right: 1.2mm; color: #444; font-size: 6pt; text-transform: uppercase; letter-spacing: .05em; }
.barras svg { display: block; width: 56mm; height: auto; }
.nota { margin: 1mm 0 0; padding: .5mm 1.5mm; border: 1pt solid #000; font-size: 7.5pt; }
table { width: 100%; margin-top: 1.5mm; border-collapse: collapse; table-layout: fixed; font-size: var(--letra, 8pt); line-height: 1.15; }
thead { display: table-header-group; }
tr { break-inside: avoid; }
th, td { padding: .35mm 1.2mm; border: .6pt solid #000; vertical-align: middle; text-align: left; }
th { background: #e8e8e8; font-size: 6.5pt; line-height: 1.2; text-transform: uppercase; letter-spacing: .04em; white-space: nowrap; }
.seccion td { background: #f2f2f2; font-weight: 700; }
/* anchos en em: crecen con la letra (20 caracteres de part number y 17 de código de fábrica en una línea) */
.c-marca { width: 2.2em; text-align: center; }
.caja { display: inline-block; width: .95em; height: .95em; border: 1pt solid #000; vertical-align: -.12em; }
.c-n { width: 2.6em; text-align: right; color: #444; }
.c-pn { width: 12.2em; }
.c-cf { width: 10.6em; }
.codigo { font-family: Consolas, "Courier New", monospace; overflow-wrap: anywhere; }
.c-cant { width: 4.6em; text-align: right; }
td.c-cant { font-size: 1.2em; font-weight: 700; line-height: 1; }
.recortada .desc { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.pie { display: flex; justify-content: space-between; align-items: flex-start; gap: 6mm; margin-top: 1.2mm; font-size: 7pt; }
.impreso { flex: 1; }
.reimpresion { font-weight: 700; }
.firma { width: 55mm; margin-top: 5mm; padding-top: .5mm; border-top: .8pt solid #000; text-align: center; }
.total { font-size: 8.5pt; font-weight: 700; white-space: nowrap; }
.total b { margin-left: 2mm; font-size: 11pt; }
`;

let cargaJsBarcode = null;

function cargarJsBarcode() {
    if (window.JsBarcode) return Promise.resolve(window.JsBarcode);
    cargaJsBarcode ??= new Promise((resolve, reject) => {
        const script = el('script', { src: URL_JSBARCODE });
        script.addEventListener('load', () => resolve(window.JsBarcode));
        script.addEventListener('error', () => {
            cargaJsBarcode = null;
            reject(new Error('No se pudo cargar el generador de código de barras.'));
        });
        document.head.append(script);
    });
    return cargaJsBarcode;
}

function codigoDeBarras(JsBarcode, valor) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    JsBarcode(svg, valor, { format: 'CODE128', width: 1.6, height: 40, margin: 0, displayValue: true, fontSize: 13 });
    return svg;
}

const formatoFecha = (iso) => new Date(iso).toLocaleString('es-PE', { dateStyle: 'short', timeStyle: 'short' });
const cantidad = (valor) => Number(valor).toLocaleString('es-PE');

function dato(etiqueta, valor) {
    return valor ? el('div', {}, el('span', {}, etiqueta), valor) : null; // etiqueta chica y valor en la misma línea
}

function partir(lista, tamano) {
    const partes = [];
    for (let i = 0; i < lista.length; i += tamano) partes.push(lista.slice(i, i + tamano));
    return partes.length ? partes : [[]];
}

/** Filas de artículos; si tienen sección (zonas propias de M&M, a futuro) se agrupan con un título. */
function filasArticulos(articulos, desde) {
    const filas = [];
    let seccionActual;
    articulos.forEach((a, i) => {
        if (a.seccion && a.seccion !== seccionActual) {
            seccionActual = a.seccion;
            filas.push(el('tr', { class: 'seccion' }, el('td', { colspan: 6 }, a.seccion)));
        }
        filas.push(el('tr', {},
            el('td', { class: 'c-marca' }, el('span', { class: 'caja' })),
            el('td', { class: 'c-n' }, String(desde + i + 1)),
            el('td', { class: 'codigo' }, a.partNumber || ''),
            el('td', { class: 'codigo' }, a.codigoFabrica || ''),
            el('td', { class: 'desc' }, a.descripcion),
            el('td', { class: 'c-cant' }, cantidad(a.cantidad)),
        ));
    });
    return filas;
}

/** Una media hoja: cabecera, listado (hasta 25 artículos) y pie. */
function mediaHoja(hoja, JsBarcode, { articulos, desde, numero, de }) {
    const ultima = numero === de;
    return el('section', { class: 'hoja' },
        el('header', { class: 'cabecera' },
            el('div', { class: 'principal' },
                el('div', { class: 'linea-zona' },
                    el('span', { class: 'titulo' }, 'Hoja de picking'),
                    el('span', { class: 'zona' }, hoja.zona),
                    hoja.tipo === 'Gratuita' ? el('span', { class: 'etiqueta' }, 'GRATUITA') : null,
                    de > 1 ? el('span', { class: 'etiqueta' }, `HOJA ${numero} DE ${de}`) : null),
                el('div', { class: 'cliente' }, hoja.cliente),
                el('div', { class: 'datos' },
                    dato('Programado', [hoja.fecha, hoja.hora].filter(Boolean).join(' ')),
                    dato('Despacho', hoja.despacho),
                    dato('Almacén', hoja.almacen),
                    dato('Transportista', hoja.transportista),
                ),
                hoja.aviso ? el('p', { class: 'nota' }, `Atención: ${hoja.aviso}`) : null,
            ),
            el('div', { class: 'barras' }, codigoDeBarras(JsBarcode, hoja.documento)),
        ),
        el('table', {},
            el('colgroup', {},
                el('col', { class: 'c-marca' }), el('col', { class: 'c-n' }), el('col', { class: 'c-pn' }),
                el('col', { class: 'c-cf' }), el('col', {}), el('col', { class: 'c-cant' })),
            el('thead', {}, el('tr', {},
                el('th', { class: 'c-marca' }, '✓'), el('th', { class: 'c-n' }, '#'), el('th', {}, 'Part number'),
                el('th', {}, 'Cód. fábrica'), el('th', {}, 'Descripción'), el('th', { class: 'c-cant' }, 'Cant.'),
            )),
            el('tbody', {}, filasArticulos(articulos, desde)),
        ),
        el('footer', { class: 'pie' },
            el('div', { class: 'impreso' },
                `Impreso por ${hoja.impresoPor || '—'} · ${formatoFecha(hoja.impresoEn)}`,
                hoja.reimpresion ? el('span', { class: 'reimpresion' }, ' · REIMPRESIÓN') : null,
            ),
            el('div', { class: 'firma' }, 'Pickeado por'),
            ultima
                ? el('div', { class: 'total' }, 'Total de unidades', el('b', {}, cantidad(hoja.totalUnidades)))
                : el('div', { class: 'total' }, `Sigue en la hoja ${numero + 1}`),
        ),
    );
}

/** Contenido de la hoja (todo como texto: nada de la BD se interpreta como HTML). */
export function construirHoja(hoja, JsBarcode) {
    const partes = partir(hoja.articulos, MAXIMO_ARTICULOS);
    return el('main', {}, partes.map((articulos, i) => mediaHoja(hoja, JsBarcode, {
        articulos, desde: i * MAXIMO_ARTICULOS, numero: i + 1, de: partes.length,
    })));
}

/**
 * Elige la letra más grande del listado con la que la media hoja no pasa de ALTO_MAXIMO_MM; si ni con la
 * más chica entra, corta las descripciones en una línea y vuelve a probar. Deja lo elegido en data-*.
 */
function ajustarAMediaHoja(seccion) {
    const altoMm = () => seccion.getBoundingClientRect().height * MM_POR_PX;
    for (const recortar of [false, true]) {
        seccion.classList.toggle('recortada', recortar);
        for (const pt of LETRAS_PT) {
            seccion.style.setProperty('--letra', `${pt}pt`);
            const alto = altoMm();
            if (alto <= ALTO_MAXIMO_MM) {
                Object.assign(seccion.dataset, { letra: pt, altoMm: alto.toFixed(1), recortada: recortar });
                return;
            }
        }
    }
    Object.assign(seccion.dataset, { letra: LETRAS_PT.at(-1), altoMm: altoMm().toFixed(1), recortada: true, excede: true });
}

/** Escribe la hoja (estilos + contenido) en un documento HTML vacío y la ajusta a media A4. */
export async function escribirHoja(doc, hoja) {
    const JsBarcode = await cargarJsBarcode();
    doc.title = `Picking ${hoja.documento} - ${hoja.zona}`;
    const estilo = doc.createElement('style');
    estilo.textContent = ESTILOS;
    doc.head.append(estilo);
    doc.body.replaceChildren(doc.adoptNode(construirHoja(hoja, JsBarcode)));
    await doc.fonts?.ready;
    doc.querySelectorAll('.hoja').forEach(ajustarAMediaHoja);
}

/** Arma la hoja en un iframe oculto y abre el diálogo de impresión. */
export async function imprimirHoja(hoja) {
    const iframe = el('iframe', {
        title: 'Hoja de picking', 'aria-hidden': 'true', tabindex: '-1',
        style: 'position:fixed;right:0;bottom:0;width:0;height:0;border:0',
    });
    document.body.append(iframe);
    try {
        const doc = iframe.contentDocument;
        doc.open();
        doc.write('<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Hoja de picking</title></head><body></body></html>');
        doc.close();
        await escribirHoja(doc, hoja);
    } catch (e) {
        iframe.remove();
        throw e;
    }
    const ventana = iframe.contentWindow;
    const quitar = () => setTimeout(() => iframe.remove(), 1000);
    ventana.addEventListener('afterprint', quitar, { once: true });
    setTimeout(() => iframe.remove(), 10 * 60 * 1000); // respaldo si el navegador no avisa
    ventana.focus();
    ventana.print();
}
