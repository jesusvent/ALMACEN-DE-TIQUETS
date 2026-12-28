import { assertEquals as igual } from 'jsr:@std/assert@1';
import { buscar, interpretarBusqueda, raiz } from '../docs/busqueda.js';

const HOY = '2026-12-28';
const t = (producto, fecha_compra, mas = {}) => ({ producto, fecha_compra, articulos: [], comercio: 'Tienda', forma_pago: 'tarjeta', tiene_garantia: false, ...mas });
const T = [
  t('Suéter de lana', '2026-12-20', { comercio: 'Zara' }),
  t('Regalos', '2026-12-05', { articulos: ['bufanda', 'suéteres de niño'], comercio: 'El Corte Inglés' }),
  t('Suéter azul', '2025-12-15'),
  t('Jersey', '2026-12-10'),
  t('Mirilla digital', '2023-05-02', { comercio: 'Leroy Merlin', tiene_garantia: true, garantia_hasta: '2026-05-02' }),
  t('Cámara de fotos', '2024-02-02', { forma_pago: 'efectivo', tiene_garantia: true, garantia_hasta: '2027-02-02' }),
  t('Lavadora', '2026-03-10', { comercio: 'MediaMarkt', tiene_garantia: true, garantia_hasta: '2029-03-10' }),
];
Deno.test('quién lo subió', () => {
  const l = [t('Taladro', '2026-07-02', { subido_por: 'Luis' }), t('Colonia', '2026-07-03', { subido_por: 'Mamá' }), t('Sofá', '2026-02-03', { subido_por: 'Julio' }), t('Mesa', '2026-07-09')];
  const q = (f) => buscar(l, interpretarBusqueda(f, HOY, ['Luis', 'Mamá', 'Julio']), HOY).encontrados.map((x) => x.producto);
  igual(q('qué ha comprado Luis'), ['Taladro']);
  igual(q('la colonia de mamá'), ['Colonia']);
  igual(q('tickets subidos por Julio'), ['Sofá']);
  igual(q('comprado en julio'), ['Mesa', 'Colonia', 'Taladro']);
  igual(q('comprado por Luis en julio de 2026'), ['Taladro']);
  igual(q('luisa'), []);
});
const b = (frase) => { const r = buscar(T, interpretarBusqueda(frase, HOY), HOY); return [r.encontrados.map((x) => x.producto), r.relacionados.map((x) => x.producto)]; };

Deno.test('suéter en Navidad desde 2026', () => {
  igual(interpretarBusqueda('Búscame un suéter comprado en Navidad desde el 2026', HOY).periodos, [{ desde: '2026-12-01', hasta: '2027-01-07' }]);
  igual(b('Búscame un suéter comprado en Navidad desde el 2026'), [['Suéter de lana', 'Regalos'], ['Jersey', 'Suéter azul']]);
});
Deno.test('mirilla electrónica sin saber la fecha', () => {
  const c = interpretarBusqueda('búscame la mirilla electrónica que no sé cuándo lo he comprado', HOY);
  igual([c.principales, c.periodos], [['mirilla electronica'], []]);
  igual(b('búscame la mirilla electrónica que no sé cuándo lo he comprado'), [[], ['Mirilla digital']]);
  igual(b('la mirilla'), [['Mirilla digital'], []]);
});
Deno.test('fechas', () => {
  const p = (f) => interpretarBusqueda(f, HOY).periodos;
  igual(p('zapatos del año pasado'), [{ desde: '2025-01-01', hasta: '2025-12-31' }]);
  igual(p('zapatos entre 2023 y 2025'), [{ desde: '2023-01-01', hasta: '2025-12-31' }]);
  igual(p('zapatos en verano de 2024'), [{ desde: '2024-06-20', hasta: '2024-09-23' }]);
  igual(p('zapatos de marzo de 2025'), [{ desde: '2025-03-01', hasta: '2025-03-31' }]);
  igual(p('zapatos de hace dos años'), [{ desde: '2024-01-01', hasta: '2024-12-31' }]);
  igual(p('zapatos en Navidad').length, 27);
});
Deno.test('tienda, pago, garantía y frases sin artículo', () => {
  igual(b('lo que compré en Leroy Merlin'), [['Mirilla digital'], []]);
  igual(b('cámara pagada en efectivo')[0], ['Cámara de fotos']);
  igual(b('qué tiene garantía')[0], ['Lavadora', 'Cámara de fotos']);
  igual(b('todo lo de 2025')[0], ['Suéter azul']);
  igual(b('una cama'), [[], []]);
  igual(interpretarBusqueda('tarjeta gráfica', HOY).principales, ['tarjeta grafica']);
  igual([raiz('sueteres'), raiz('electronico'), raiz('jerseis')], [raiz('sueter'), raiz('electronica'), raiz('jersey')]);
});
