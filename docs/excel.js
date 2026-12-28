import { CATEGORIAS, REEMBOLSOS, devueltaDelTodo, esDevolucion, euros, fechaES, reembolsado, textoMeses } from './logica.js';

let carga;
function cargarExcelJS() {
  carga ??= new Promise((ok, mal) => {
    const s = document.createElement('script');
    s.src = 'vendor/exceljs.min.js';
    s.onload = () => ok(globalThis.ExcelJS);
    s.onerror = () => { carga = null; mal(new Error('No se ha podido preparar el Excel.')); };
    document.head.append(s);
  });
  return carga;
}

/** Crea el libro. leerFoto(t) devuelve { datos: ArrayBuffer, ancho, alto } o null. */
export async function crearExcel(tickets, leerFoto, ExcelJS) {
  ExcelJS ??= await cargarExcelJS();
  const libro = new ExcelJS.Workbook();
  const h = libro.addWorksheet('Tickets', { views: [{ state: 'frozen', ySplit: 1 }] });
  h.columns = [
    ['Nº', 6], ['Tipo', 13], ['Fecha', 13], ['Producto', 34], ['Artículos del ticket', 40], ['Tienda', 24], ['Importe (€)', 13], ['Forma de pago', 15],
    ['Tipo de tarjeta', 20], ['Garantía', 10], ['Duración', 13], ['Garantía hasta', 16], ['Origen de la garantía', 21],
    ['Tipo de producto', 22], ['Devuelto', 12], ['Qué se devolvió y cuándo', 38], ['Reembolsado (€)', 16], ['Ticket relacionado', 24], ['Subido por', 18], ['Foto del ticket', 24],
  ].map(([header, width]) => ({ header, width }));
  const cab = h.getRow(1);
  cab.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  cab.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF14532D' } };
  const fecha = (f) => (f ? new Date(`${f}T00:00:00Z`) : null);
  const origen = { indicada: 'Indicada por la familia', legal: 'Garantía legal (España)', ninguna: '' };
  const numero = new Map(tickets.map((t, i) => [t.id, i + 1]));
  let sinFoto = 0;
  for (const t of tickets) {
    const dev = esDevolucion(t);
    const suyas = t.devoluciones || [];
    const fin = devueltaDelTodo(t);
    const conGarantia = t.tiene_garantia && !fin;
    // En una devolución el importe va en negativo, para que la suma de la columna sea lo gastado de verdad.
    const importe = t.importe === null || t.importe === undefined ? null : Number(t.importe) * (dev ? -1 : 1);
    const fila = h.addRow([numero.get(t.id), dev ? 'Devolución' : 'Compra', fecha(t.fecha_compra), t.producto, (t.articulos || []).join(', '), t.comercio, importe, REEMBOLSOS[t.forma_pago] || '',
      t.tipo_tarjeta || '', dev ? '' : conGarantia ? 'Sí' : 'No', conGarantia ? textoMeses(t.garantia_meses) : '',
      conGarantia ? fecha(t.garantia_hasta) : null, conGarantia ? origen[t.garantia_origen] : '', dev ? '' : CATEGORIAS[t.categoria],
      dev ? '' : fin ? 'Todo' : suyas.length ? 'En parte' : 'No', suyas.map((d) => `${fechaES(d.fecha_compra)}: ${d.producto} (${euros(d.importe)})`).join('\n'),
      suyas.length ? reembolsado(t) : null,
      dev ? (t.compra ? `Compra nº ${numero.get(t.compra.id)}, del ${fechaES(t.compra.fecha_compra)}` : 'Sin relacionar') : suyas.map((d) => `Devolución nº ${numero.get(d.id)}`).join('\n'), t.subido_por || '']);
    fila.height = 150;
    fila.alignment = { vertical: 'top', wrapText: true };
    fila.getCell(3).numFmt = fila.getCell(12).numFmt = 'dd/mm/yyyy';
    fila.getCell(7).numFmt = fila.getCell(17).numFmt = '#,##0.00';
    const foto = await leerFoto(t).catch(() => null);
    if (!foto) { sinFoto++; fila.getCell(20).value = 'Foto no disponible'; continue; }
    const escala = Math.min(160 / foto.ancho, 190 / foto.alto);
    h.addImage(libro.addImage({ buffer: foto.datos, extension: 'jpeg' }), {
      tl: { col: 19.05, row: fila.number - 1 + 0.03 },
      ext: { width: foto.ancho * escala, height: foto.alto * escala }, editAs: 'oneCell',
    });
  }
  h.autoFilter = { from: 'A1', to: 'S1' };
  return { datos: await libro.xlsx.writeBuffer(), sinFoto };
}
