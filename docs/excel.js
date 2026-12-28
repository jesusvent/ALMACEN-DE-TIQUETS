import { CATEGORIAS, PAGOS, textoMeses } from './logica.js';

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
    ['Fecha de compra', 16], ['Producto', 34], ['Artículos del ticket', 40], ['Lugar de compra', 24], ['Importe (€)', 13], ['Forma de pago', 15],
    ['Tipo de tarjeta', 20], ['Garantía', 10], ['Duración', 13], ['Garantía hasta', 16], ['Origen de la garantía', 21],
    ['Tipo de producto', 22], ['Foto del ticket', 24],
  ].map(([header, width]) => ({ header, width }));
  const cab = h.getRow(1);
  cab.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  cab.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF14532D' } };
  const fecha = (f) => (f ? new Date(`${f}T00:00:00Z`) : null);
  const origen = { indicada: 'Indicada por la familia', legal: 'Garantía legal (España)', ninguna: '' };
  let sinFoto = 0;
  for (const t of tickets) {
    const fila = h.addRow([fecha(t.fecha_compra), t.producto, (t.articulos || []).join(', '), t.comercio, t.importe ?? null, PAGOS[t.forma_pago] || '',
      t.tipo_tarjeta || '', t.tiene_garantia ? 'Sí' : 'No', t.tiene_garantia ? textoMeses(t.garantia_meses) : '',
      fecha(t.garantia_hasta), origen[t.garantia_origen], CATEGORIAS[t.categoria]]);
    fila.height = 150;
    fila.alignment = { vertical: 'top', wrapText: true };
    fila.getCell(1).numFmt = fila.getCell(10).numFmt = 'dd/mm/yyyy';
    fila.getCell(5).numFmt = '#,##0.00';
    const foto = await leerFoto(t).catch(() => null);
    if (!foto) { sinFoto++; fila.getCell(13).value = 'Foto no disponible'; continue; }
    const escala = Math.min(160 / foto.ancho, 190 / foto.alto);
    h.addImage(libro.addImage({ buffer: foto.datos, extension: 'jpeg' }), {
      tl: { col: 12.05, row: fila.number - 1 + 0.03 },
      ext: { width: foto.ancho * escala, height: foto.alto * escala }, editAs: 'oneCell',
    });
  }
  h.autoFilter = { from: 'A1', to: 'L1' };
  return { datos: await libro.xlsx.writeBuffer(), sinFoto };
}
