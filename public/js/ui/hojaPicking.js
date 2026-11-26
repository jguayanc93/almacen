// Hoja de picking: listado de lo que hay que recoger en una zona, con código de barras del documento.
// Se arma en un iframe oculto con estilos de impresión propios (A4) y se abre el diálogo de impresión
// del navegador (desde ahí también se puede "Guardar como PDF"). No necesita nada instalado en el servidor.
//   await imprimirHoja(hoja)   // hoja = respuesta de 'zona:imprimir' o 'zona:reimprimir'
import { el } from '../dom.js';

const URL_JSBARCODE = new URL('../../vendor/jsbarcode/JsBarcode.all.min.js', import.meta.url).href;

const ESTILOS = `
@page { size: A4 portrait; margin: 12mm; }
* { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
body { margin: 0; color: #000; font: 10pt "Segoe UI", Arial, sans-serif; }
.cabecera { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; padding-bottom: 6px; border-bottom: 2px solid #000; }
.titulo { font-size: 8.5pt; letter-spacing: .12em; text-transform: uppercase; }
.zona { font-size: 22pt; font-weight: 700; line-height: 1.1; }
.documento { margin-top: 2px; font: 700 13pt Consolas, "Courier New", monospace; }
.gratuita { display: inline-block; margin-left: 6px; padding: 0 6px; border: 1.5px solid #000; font: 700 8.5pt "Segoe UI", Arial, sans-serif; vertical-align: middle; }
.cliente { margin-top: 2px; font-size: 11pt; font-weight: 600; }
.barras svg { display: block; width: 62mm; height: auto; }
.datos { display: grid; grid-template-columns: repeat(3, 1fr); gap: 4px 16px; margin: 8px 0 4px; }
.datos div { font-size: 9pt; }
.datos span { display: block; color: #444; font-size: 7.5pt; text-transform: uppercase; letter-spacing: .05em; }
.nota { margin: 6px 0; padding: 4px 6px; border: 1px solid #000; font-size: 9pt; }
table { width: 100%; margin-top: 8px; border-collapse: collapse; }
thead { display: table-header-group; }
tr { break-inside: avoid; }
th, td { padding: 5px 6px; border: 1px solid #000; vertical-align: top; text-align: left; }
th { background: #e8e8e8; font-size: 8pt; text-transform: uppercase; letter-spacing: .04em; }
.seccion td { background: #f2f2f2; font-weight: 700; }
.marca { width: 10mm; text-align: center; }
.caja { display: inline-block; width: 5mm; height: 5mm; border: 1.5px solid #000; }
.n { width: 8mm; text-align: right; color: #444; }
.codigo { white-space: nowrap; font: 9pt Consolas, "Courier New", monospace; }
.cant { width: 18mm; text-align: right; font-size: 13pt; font-weight: 700; }
th.cant { font-size: 8pt; }
.total td { border: 0; padding-top: 4px; text-align: right; font-weight: 700; }
.pie { display: flex; justify-content: space-between; align-items: flex-end; gap: 24px; margin-top: 18px; font-size: 8.5pt; }
.firma { min-width: 65mm; padding-top: 3px; border-top: 1px solid #000; text-align: center; }
.reimpresion { font-weight: 700; }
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
    JsBarcode(svg, valor, { format: 'CODE128', width: 1.6, height: 42, margin: 0, displayValue: true, fontSize: 12 });
    return svg;
}

const formatoFecha = (iso) => new Date(iso).toLocaleString('es-PE', { dateStyle: 'short', timeStyle: 'short' });
const cantidad = (valor) => Number(valor).toLocaleString('es-PE');

function dato(etiqueta, valor) {
    return valor ? el('div', {}, el('span', {}, etiqueta), valor) : null;
}

/** Filas de artículos; si tienen sección (zonas propias de M&M, a futuro) se agrupan con un título. */
function filasArticulos(articulos) {
    const filas = [];
    let seccionActual;
    articulos.forEach((a, i) => {
        if (a.seccion && a.seccion !== seccionActual) {
            seccionActual = a.seccion;
            filas.push(el('tr', { class: 'seccion' }, el('td', { colspan: 6 }, a.seccion)));
        }
        filas.push(el('tr', {},
            el('td', { class: 'marca' }, el('span', { class: 'caja' })),
            el('td', { class: 'n' }, String(i + 1)),
            el('td', { class: 'codigo' }, a.codigo),
            el('td', { class: 'codigo' }, a.codigoFabrica || ''),
            el('td', {}, a.descripcion),
            el('td', { class: 'cant' }, cantidad(a.cantidad)),
        ));
    });
    return filas;
}

/** Contenido de la hoja (todo como texto: nada de la BD se interpreta como HTML). */
export function construirHoja(hoja, JsBarcode) {
    const parcial = hoja.articulos.length !== hoja.totalArticulosDocumento;
    return el('main', {},
        el('header', { class: 'cabecera' },
            el('div', {},
                el('div', { class: 'titulo' }, 'Hoja de picking'),
                el('div', { class: 'zona' }, hoja.zona),
                el('div', { class: 'documento' }, hoja.documento,
                    hoja.tipo === 'Gratuita' ? el('span', { class: 'gratuita' }, 'GRATUITA') : null),
                el('div', { class: 'cliente' }, hoja.cliente),
            ),
            el('div', { class: 'barras' }, codigoDeBarras(JsBarcode, hoja.documento)),
        ),
        el('section', { class: 'datos' },
            dato('Programado', [hoja.fecha, hoja.hora].filter(Boolean).join(' ')),
            dato('Despacho', hoja.despacho),
            dato('Almacén', hoja.almacen),
            dato('Artículos', parcial
                ? `${hoja.articulos.length} de ${hoja.totalArticulosDocumento} del documento`
                : String(hoja.articulos.length)),
            dato('Unidades', cantidad(hoja.totalUnidades)),
            dato('Transportista', hoja.transportista),
        ),
        hoja.observacion ? el('p', { class: 'nota' }, `Observación: ${hoja.observacion}`) : null,
        hoja.aviso ? el('p', { class: 'nota' }, `Atención: ${hoja.aviso}`) : null,
        el('table', {},
            el('thead', {}, el('tr', {},
                el('th', { class: 'marca' }, '✓'), el('th', { class: 'n' }, '#'), el('th', {}, 'Código'),
                el('th', {}, 'Cód. fábrica'), el('th', {}, 'Descripción'), el('th', { class: 'cant' }, 'Cant.'),
            )),
            el('tbody', {}, filasArticulos(hoja.articulos)),
            el('tfoot', {}, el('tr', { class: 'total' },
                el('td', { colspan: 5 }, 'Total de unidades'), el('td', { class: 'cant' }, cantidad(hoja.totalUnidades)),
            )),
        ),
        el('footer', { class: 'pie' },
            el('div', {},
                `Impreso por ${hoja.impresoPor || '—'} · ${formatoFecha(hoja.impresoEn)}`,
                hoja.reimpresion ? el('span', { class: 'reimpresion' }, ' · REIMPRESIÓN') : null,
            ),
            el('div', { class: 'firma' }, 'Pickeado por'),
        ),
    );
}

/** Escribe la hoja (estilos + contenido) en un documento HTML vacío. */
export async function escribirHoja(doc, hoja) {
    const JsBarcode = await cargarJsBarcode();
    doc.title = `Picking ${hoja.documento} - ${hoja.zona}`;
    const estilo = doc.createElement('style');
    estilo.textContent = ESTILOS;
    doc.head.append(estilo);
    doc.body.replaceChildren(doc.adoptNode(construirHoja(hoja, JsBarcode)));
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
