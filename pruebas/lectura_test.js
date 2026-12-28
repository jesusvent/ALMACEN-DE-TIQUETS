import { assertEquals as igual } from 'jsr:@std/assert@1';
import { datosDelTicket, fechaDelTicket, unir } from '../docs/lectura.js';
import { fechaDicha } from '../docs/logica.js';

const HOY = '2026-12-28';
Deno.test('fecha del ticket', () => {
  const f = (t) => fechaDelTicket(t, HOY);
  igual(f('FECHA 10/03/2026 18:42'), '2026-03-10');
  igual(f('10-03-26 18:42'), '2026-03-10');
  igual(f('2026-03-10'), '2026-03-10');
  igual(f('10 MAR 2026'), '2026-03-10');
  igual(f('Devolución hasta 09/04/2026\n10/03/2026 18:42'), '2026-03-10');
  igual(f('Caduca 01/01/2027\nTel 96.123.45.67'), null);
  igual(f('31/02/2026'), null);
});
Deno.test('datos impresos', () => {
  const d = datosDelTicket(`EL CORTE INGLÉS S.A.
C/ Colón 27 Valencia CIF A28017895
Fecha: 20/12/2026 12:03
1 JERSEY LANA AZUL 39,95
2 CALCETINES NIÑO 7,90 €
SUBTOTAL 47,85
IVA 21% 8,30
TOTAL 47,85 €
VISA DEBITO ************1234
Cambios hasta 20/02/2027`, HOY);
  igual(d, { fecha_compra: '2026-12-20', importe: 47.85, forma_pago: 'tarjeta', tipo_tarjeta: 'Visa débito', comercio: 'El Corte Inglés', articulos: ['jersey lana azul', 'calcetines niño'] });
  const e = datosDelTicket('Ferretería Paco\n05/02/25\nBROCA 8MM 3,50\nTOTAL 1.203,50\nEFECTIVO 1.210,00\nCAMBIO 6,50', HOY);
  igual([e.comercio, e.fecha_compra, e.importe, e.forma_pago, e.articulos], ['Ferretería Paco', '2025-02-05', 1203.5, 'efectivo', ['broca 8mm']]);
});
Deno.test('unir lo leído y lo dicho', () => {
  const leido = { fecha_compra: '2026-03-10', importe: 449, forma_pago: 'tarjeta', tipo_tarjeta: 'Visa', comercio: 'MediaMarkt', articulos: ['lvd balay 9kg'] };
  const u = unir(leido, 'es una lavadora con tres años de garantía', HOY);
  igual([u.producto, u.comercio, u.fecha_compra, u.tipo_tarjeta, u.garantia_indicada_meses, u.categoria], ['Lavadora', 'MediaMarkt', '2026-03-10', 'Visa', 36, 'bien_nuevo']);
  igual(unir(leido, '', HOY).producto, 'Lvd balay 9kg');
  igual(unir({ ...leido, comercio: 'Mercadona' }, '', HOY).categoria, 'sin_garantia');
});
Deno.test('fecha dicha', () => {
  igual(fechaDicha('lo compré el 10 de marzo', HOY), '2026-03-10');
  igual(fechaDicha('el 30 de diciembre', HOY), '2025-12-30');
  igual(fechaDicha('ayer', HOY), '2026-12-27');
  igual(fechaDicha('un taladro', HOY), null);
});
