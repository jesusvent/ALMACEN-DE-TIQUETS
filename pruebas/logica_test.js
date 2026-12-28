import { assertEquals as igual } from 'jsr:@std/assert@1';
import { camposQueFaltan, estadoGarantia, interpretarVoz, mesesLegales, resolverGarantia, sumarMeses, textoMeses } from '../docs/logica.js';

Deno.test('sumar meses', () => {
  igual(sumarMeses('2026-12-28', 36), '2029-12-28');
  igual(sumarMeses('2024-02-29', 36), '2027-02-28');
  igual(sumarMeses('2026-01-31', 1), '2026-02-28');
  igual(sumarMeses('2026-12-31', 2), '2027-02-28');
});
Deno.test('garantía legal', () => {
  igual(mesesLegales('bien_nuevo', '2022-01-01'), 36);
  igual(mesesLegales('bien_nuevo', '2021-12-31'), 24);
  igual(mesesLegales('segunda_mano', '2026-01-01'), 12);
  igual(mesesLegales('contenido_digital', '2026-01-01'), 24);
  igual(mesesLegales('sin_garantia', '2026-01-01'), 0);
});
Deno.test('manda lo indicado, con aviso si es menos que la ley', () => {
  const b = { categoria: 'bien_nuevo', fecha_compra: '2026-03-10' };
  const l = resolverGarantia({ ...b, garantia_indicada_meses: null });
  igual([l.garantia_origen, l.garantia_hasta, l.aviso], ['legal', '2029-03-10', '']);
  const i = resolverGarantia({ ...b, garantia_indicada_meses: 24 });
  igual([i.garantia_origen, i.garantia_hasta, i.aviso !== ''], ['indicada', '2028-03-10', true]);
  const n = resolverGarantia({ ...b, garantia_indicada_meses: 0 });
  igual([n.tiene_garantia, n.garantia_origen, n.garantia_hasta], [false, 'ninguna', null]);
});
Deno.test('estado y textos', () => {
  const t = { tiene_garantia: true, garantia_hasta: '2026-12-28' };
  igual(estadoGarantia(t, '2026-12-28').clase, 'pronto');
  igual(estadoGarantia(t, '2026-12-29').clase, 'fin');
  igual(estadoGarantia(t, '2026-01-01').clase, 'ok');
  igual([textoMeses(12), textoMeses(36), textoMeses(18)], ['1 año', '3 años', '18 meses']);
  igual(camposQueFaltan({ producto: 'x', comercio: 'y', fecha_compra: 'z', forma_pago: 'tarjeta' }), ['qué tarjeta']);
});
Deno.test('voz en modo de prueba', () => {
  const a = interpretarVoz('Es una lavadora del MediaMarkt, pagada con la Visa de débito, con tres años de garantía');
  igual([a.producto, a.comercio, a.forma_pago, a.tipo_tarjeta, a.garantia_indicada_meses], ['Lavadora', 'MediaMarkt', 'tarjeta', 'Visa débito', 36]);
  const b = interpretarVoz('un taladro comprado en Leroy Merlin pagado en efectivo sin garantía');
  igual([b.producto, b.comercio, b.forma_pago, b.garantia_indicada_meses], ['Taladro', 'Leroy Merlin', 'efectivo', 0]);
  igual(interpretarVoz('unos zapatos en Zara').garantia_indicada_meses, null);
  igual(interpretarVoz('unos zapatos en Zara pagados en efectivo').comercio, 'Zara');
});
