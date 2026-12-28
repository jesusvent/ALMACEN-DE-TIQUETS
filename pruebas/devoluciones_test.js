import { assertEquals as igual } from 'jsr:@std/assert@1';
import { articulosDe, buscar, comprasPosibles, interpretarBusqueda, mismoArticulo } from '../docs/busqueda.js';
import { datosDelTicket, pareceDevolucion, unir } from '../docs/lectura.js';
import { estadoGarantia, hablaDeDevolucion, quitarDevolucion, reembolsado, relacionar } from '../docs/logica.js';

const HOY = '2026-12-28';
const TICKET = `ZARA
27-12-2026 17:20
DEVOLUCION
COMPRA ORIGINAL 20-12-2026
BUFANDA LANA GRIS -15,95
TOTAL -15,95
EFECTIVO -15,95`;
const datos = () => [
  { id: 'b', producto: 'Suéter', articulos: ['jersey punto cuello v', 'bufanda lana gris'], comercio: 'Zara', fecha_compra: '2026-12-20', importe: 45.9, tiene_garantia: true, garantia_hasta: '2029-12-20' },
  { id: 'z', producto: 'Pantalón', articulos: [], comercio: 'Zara', fecha_compra: '2026-12-22', importe: 30, tiene_garantia: false },
  { id: 'l', producto: 'Lavadora', articulos: [], comercio: 'MediaMarkt', fecha_compra: '2026-03-10', importe: 400, tiene_garantia: false },
];
const dev = (mas) => ({ id: 'd', tipo: 'devolucion', compra_id: 'b', producto: 'bufanda lana gris', articulos: ['bufanda lana gris'], comercio: 'Zara', fecha_compra: '2026-12-27', importe: 15.95, devuelto_todo: false, tiene_garantia: false, ...mas });

Deno.test('distingue un ticket de devolución de uno de compra', () => {
  for (const s of ['DEVOLUCION', 'TICKET DE DEVOLUCIÓN', 'Total reembolso 15,95', 'TICKET DE ABONO', 'FACTURA RECTIFICATIVA']) igual(pareceDevolucion(s), true, s);
  for (const s of ['Devoluciones hasta 09/04/2026', 'Plazo de devolución 30 días', 'Para la devolución presente este ticket', 'No se admite devolución', 'A devolver 4,10', 'Abono universal 5L 6,95']) igual(pareceDevolucion(s), false, s);
});
Deno.test('datos del ticket de devolución', () => {
  const d = datosDelTicket(TICKET, HOY);
  igual([d.devolucion, d.fecha_compra, d.fecha_original, d.importe, d.forma_pago, d.comercio, d.articulos], [true, '2026-12-27', '2026-12-20', 15.95, 'efectivo', 'Zara', ['bufanda lana gris']]);
  igual(datosDelTicket('ZARA\nFECHA DEVOLUCION 27/12/2026\nBUFANDA 15,95\nTOTAL DEVUELTO 15,95', HOY).fecha_compra, '2026-12-27');
  igual(datosDelTicket('ZARA\n27/12/2026\nBUFANDA -15,95\nTOTAL -15,95', HOY).devolucion, true);
});
Deno.test('lo que se dice de una devolución', () => {
  igual(['He devuelto la bufanda', 'Es una devolución', 'Me han reembolsado 20 euros', 'devolví el suéter'].map(hablaDeDevolucion), [true, true, true, true]);
  igual(['Es una lavadora con tres años de garantía', 'Se puede devolver en enero'].map(hablaDeDevolucion), [false, false]);
  igual(quitarDevolucion('Me han devuelto 15,95 euros de la bufanda'), 'la bufanda');
  const r = unir({ ...datosDelTicket(TICKET, HOY), forma_pago: null }, 'He devuelto la bufanda de lana y me han dado un vale', HOY);
  igual([r.tipo, r.dicho.startsWith('Bufanda'), r.forma_pago], ['devolucion', true, 'vale']);
});
Deno.test('propone la compra correcta', () => {
  const p = (d) => { const r = comprasPosibles(d, datos()); return [r.segura, r.compras[0]?.id]; };
  igual(p({ ...datosDelTicket(TICKET, HOY) }), [true, 'b']);
  igual(p({ dicho: 'Bufanda', articulos: [], comercio: '', fecha_compra: HOY }), [true, 'b']);
  igual(p({ dicho: '', articulos: [], comercio: 'Zara', fecha_compra: HOY })[0], false);
  igual(p({ dicho: 'Bufanda', articulos: [], comercio: 'Zara', fecha_compra: '2026-12-01' })[0], false);
  igual([mismoArticulo('bufanda', 'BUFANDA LANA GRIS'), mismoArticulo('jersey lana', 'bufanda lana gris')], [true, false]);
  igual(articulosDe(datos()[0]), ['jersey punto cuello v', 'bufanda lana gris']);
  igual(articulosDe({ producto: 'Lavadora', articulos: ['lavadora balay 9kg'] }), ['lavadora balay 9kg']);
});
Deno.test('la garantía sigue si se devuelve una parte y termina si se devuelve todo', () => {
  const [a] = relacionar([...datos(), dev()]);
  igual([estadoGarantia(a, HOY).clase, reembolsado(a)], ['ok', 15.95]);
  const l = relacionar([...datos(), dev(), dev({ id: 'e', importe: 29.95, fecha_compra: '2026-12-28', devuelto_todo: true })]);
  igual([estadoGarantia(l[0], HOY).texto, reembolsado(l[0]), estadoGarantia(l[3], HOY).texto], ['Devuelto el 28/12/2026', 45.9, 'Comprado el 20/12/2026']);
  igual(estadoGarantia(relacionar([dev()])[0], HOY).texto, 'Sin relacionar');
});
Deno.test('buscar devoluciones', () => {
  const l = relacionar([...datos(), dev()]);
  const b = (f) => { const r = buscar(l, interpretarBusqueda(f, HOY), HOY); return [r.encontrados.map((t) => t.id), r.relacionados.map((t) => t.id)]; };
  igual(b('qué he devuelto'), [['d', 'b'], []]);
  igual(b('la bufanda que devolví'), [['d', 'b'], []]);
  igual(b('jersey'), [['b'], ['d']]);
  igual(b('pantalón'), [['z'], []]);
});
