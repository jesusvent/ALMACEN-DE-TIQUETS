// Reglas de la aplicación, sin pantalla ni red (se prueban en pruebas/logica_test.js).

export const CATEGORIAS = {
  bien_nuevo: 'Producto nuevo',
  segunda_mano: 'Segunda mano',
  contenido_digital: 'Contenido digital',
  sin_garantia: 'Consumible o servicio',
};

export const PAGOS = { tarjeta: 'Tarjeta', efectivo: 'Efectivo' };

/** Suma meses a una fecha AAAA-MM-DD sin saltar de mes (31 ene + 1 mes = 28/29 feb). */
export function sumarMeses(fecha, meses) {
  const [a, m, d] = fecha.split('-').map(Number);
  const total = a * 12 + (m - 1) + meses;
  const anio = Math.floor(total / 12);
  const mes = total % 12;
  const ultimo = new Date(Date.UTC(anio, mes + 1, 0)).getUTCDate();
  const p = (n) => String(n).padStart(2, '0');
  return `${anio}-${p(mes + 1)}-${p(Math.min(d, ultimo))}`;
}

/**
 * Garantía legal en España para consumidores (art. 120 del RDL 1/2007,
 * redacción del RDL 7/2021, para compras desde el 1-1-2022):
 *   bienes nuevos 3 años; contenido digital 2 años.
 *   Segunda mano: se puede pactar un plazo menor, nunca inferior a 1 año.
 * Antes de esa fecha eran 2 años. Para segunda mano se usa 1 año, el mínimo seguro.
 */
export function mesesLegales(categoria, fecha) {
  if (categoria === 'sin_garantia') return 0;
  if (categoria === 'segunda_mano') return 12;
  if (categoria === 'contenido_digital') return 24;
  return fecha && fecha < '2022-01-01' ? 24 : 36;
}

/** Lo que diga la familia manda; si no dice nada, se aplica la ley. */
export function resolverGarantia({ categoria, fecha_compra, garantia_indicada_meses }) {
  const legal = mesesLegales(categoria, fecha_compra);
  const indicada = garantia_indicada_meses;
  const hayIndicada = indicada !== null && indicada !== undefined && indicada !== '';
  const meses = hayIndicada ? Number(indicada) : legal;
  let aviso = '';
  if (hayIndicada && meses < legal) {
    aviso = `Has indicado ${textoMeses(meses)}, pero la garantía legal sería de ${textoMeses(legal)}.`;
  } else if (!hayIndicada && categoria === 'segunda_mano') {
    aviso = 'En segunda mano se toma 1 año, el mínimo legal. Si pactaste más, indícalo.';
  }
  return {
    tiene_garantia: meses > 0,
    garantia_meses: meses,
    garantia_origen: meses === 0 ? 'ninguna' : hayIndicada ? 'indicada' : 'legal',
    garantia_hasta: meses > 0 && fecha_compra ? sumarMeses(fecha_compra, meses) : null,
    aviso,
  };
}

export function textoMeses(m) {
  if (!m) return 'sin garantía';
  if (m % 12 === 0) return m === 12 ? '1 año' : `${m / 12} años`;
  return m === 1 ? '1 mes' : `${m} meses`;
}

export function estadoGarantia(t, hoy) {
  if (!t.tiene_garantia || !t.garantia_hasta) return { clase: 'no', texto: 'Sin garantía' };
  const dias = Math.round((Date.parse(t.garantia_hasta) - Date.parse(hoy)) / 864e5);
  if (dias < 0) return { clase: 'fin', texto: 'Garantía terminada' };
  if (dias <= 60) return { clase: 'pronto', texto: dias === 0 ? 'Termina hoy' : `Termina en ${dias} ${dias === 1 ? 'día' : 'días'}` };
  return { clase: 'ok', texto: `Hasta ${fechaES(t.garantia_hasta)}` };
}

export function fechaES(f) {
  return f ? f.split('-').reverse().join('/') : '';
}

export function hoyLocal(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function camposQueFaltan(t) {
  const f = [];
  if (!t.producto) f.push('qué es');
  if (!t.comercio) f.push('dónde lo comprasteis');
  if (!t.fecha_compra) f.push('la fecha');
  if (!t.forma_pago) f.push('si fue con tarjeta o en efectivo');
  if (t.forma_pago === 'tarjeta' && !t.tipo_tarjeta) f.push('qué tarjeta');
  return f;
}

const NUM = { un: 1, uno: 1, una: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10, doce: 12, dieciocho: 18, veinticuatro: 24 };

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

/** Fecha dicha de viva voz: «hoy», «ayer», «el 10 de marzo», «el 10 de marzo de 2025». */
export function fechaDicha(texto, hoy) {
  const t = texto.toLowerCase();
  if (/\bhoy\b/.test(t)) return hoy;
  if (/\bayer\b/.test(t)) return new Date(Date.parse(hoy) - 864e5).toISOString().slice(0, 10);
  const m = t.match(new RegExp(`\\b(\\d{1,2}|uno|primero) de (${MESES.join('|')})(?: del? (?:año )?(\\d{4}))?`));
  if (!m) return null;
  const p = (n) => String(n).padStart(2, '0');
  const dia = `${p(MESES.indexOf(m[2]) + 1)}-${p(Number(m[1]) || 1)}`;
  const anio = Number(hoy.slice(0, 4));
  const f = `${m[3] || (dia > hoy.slice(5) ? anio - 1 : anio)}-${dia}`;
  const d = new Date(`${f}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === f && f <= hoy ? f : null;
}

/** Saca los datos de lo que se ha dicho. Lo que no se menciona queda vacío. */
export function interpretarVoz(texto) {
  const t = texto.toLowerCase().normalize('NFC');
  const r = { producto: '', comercio: '', forma_pago: null, tipo_tarjeta: '', garantia_indicada_meses: null, categoria: 'bien_nuevo', fecha_compra: null, importe: null };

  if (/\befectivo\b|\bmetálico\b/.test(t)) r.forma_pago = 'efectivo';
  const tarj = t.match(/\b(visa|mastercard|master card|maestro|american express|amex)\b(\s+(?:de\s+)?(débito|crédito))?/);
  const clase = t.match(/\b(?:tarjeta\s+(?:de\s+)?)(débito|crédito)/);
  if (tarj || /\btarjeta\b/.test(t)) {
    r.forma_pago = 'tarjeta';
    const partes = [tarj?.[1], tarj?.[3] || clase?.[1]].filter(Boolean).join(' ');
    r.tipo_tarjeta = partes ? partes[0].toUpperCase() + partes.slice(1) : '';
  }

  if (/(sin|no tiene|no lleva) garantía/.test(t)) r.garantia_indicada_meses = 0;
  else if (/garantía/.test(t)) {
    const g = t.match(/(\d+|[a-záéíóú]+)\s+(años?|mes(?:es)?)/);
    const n = g && (Number(g[1]) || NUM[g[1]]);
    if (n) r.garantia_indicada_meses = g[2].startsWith('a') ? n * 12 : n;
  }
  if (/segunda mano|reacondicionad/.test(t)) r.categoria = 'segunda_mano';
  else if (/\b(comida|cena|desayuno|supermercado|restaurante|gasolina|gasoil|combustible|peluquería|entradas|farmacia)\b/.test(t)) r.categoria = 'sin_garantia';

  const corte = '(?=,|\\.|$|\\s+(?:con|pagad[oa]s?|y|tiene|sin|por|el|de)\\s)';
  const com = texto.match(new RegExp(`\\b(?:en|del)\\s+(?!efectivo|metálico)(?:el\\s+|la\\s+)?(.+?)${corte}`, 'i'));
  if (com) r.comercio = com[1].trim();
  const prod = texto.match(/^\s*(?:(?:esto|este ticket|este)\s+)?(?:es\s+)?(?:de\s+)?(?:(?:un|una|unos|unas|el|la)\s+)?(.+?)(?=,|\.|$|\s+(?:comprad[oa]s?|en|del|con|pagad[oa]s?)\s)/i);
  if (prod) r.producto = prod[1].trim().replace(/^./, (c) => c.toUpperCase());
  return r;
}
