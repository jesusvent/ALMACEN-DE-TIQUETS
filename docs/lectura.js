// Lee el texto de la foto en el propio móvil (Tesseract) y saca de él los datos del ticket. Gratis y sin enviar la foto a nadie.
import { fechaDicha, hablaDeDevolucion, interpretarVoz, quitarDevolucion } from './logica.js';

const RUTA = new URL('vendor/ocr/', import.meta.url).href;
// Sin avances durante este tiempo (ms), se da por fallida la lectura y se rellena a mano.
export const ESPERA = { cargar: 90000, leer: 45000 };
let lector;
let trabajo = null; // el actual: se le avisa de cada avance

/** Ejecuta una tarea del lector y la abandona si deja de avanzar. */
async function vigilar(ms, avance, tarea) {
  let reloj;
  const parado = new Promise((_, mal) => {
    trabajo = (m) => {
      clearTimeout(reloj);
      reloj = setTimeout(() => mal(new Error('El lector no responde')), ms);
      if (m?.status === 'recognizing text') avance?.(m.progress);
    };
    trabajo();
  });
  try { return await Promise.race([tarea(), parado]); } finally { clearTimeout(reloj); trabajo = null; }
}

function cerrarLector() {
  lector?.then((w) => w.terminate()).catch(() => {});
  lector = null;
}
function abrirLector() {
  lector ??= (async () => {
    if (!globalThis.Tesseract) {
      await new Promise((ok, mal) => {
        const s = document.createElement('script');
        s.src = `${RUTA}tesseract.min.js`;
        s.onload = ok;
        s.onerror = () => mal(new Error('No se ha podido cargar el lector.'));
        document.head.append(s);
      });
    }
    const w = await globalThis.Tesseract.createWorker('spa', 1, { workerPath: `${RUTA}worker.min.js`, corePath: RUTA.slice(0, -1), langPath: RUTA.slice(0, -1), workerBlobURL: false, logger: (m) => trabajo?.(m) });
    // 4: una columna con líneas de distinto tamaño; fue lo que mejor leyó tickets en las pruebas.
    await w.setParameters({ tessedit_pageseg_mode: '4', preserve_interword_spaces: '1', user_defined_dpi: '200' });
    return w;
  })().catch((e) => { lector = null; throw e; });
  return lector;
}
export const prepararLector = () => { abrirLector().catch(console.warn); };

/**
 * Limpia la foto antes de leerla: gris, suavizado del ruido y división por el brillo de alrededor,
 * que deja el papel blanco aunque haya sombras. Devuelve un lienzo.
 */
export async function limpiarFoto(foto, { lado = 1800, suave = 2 } = {}) {
  const bmp = await createImageBitmap(foto);
  const k = Math.min(1.6, lado / Math.max(bmp.width, bmp.height));
  const w = Math.round(bmp.width * k);
  const h = Math.round(bmp.height * k);
  const c = Object.assign(document.createElement('canvas'), { width: w, height: h });
  const x = c.getContext('2d', { willReadFrequently: true });
  x.drawImage(bmp, 0, 0, w, h);
  bmp.close();
  const img = x.getImageData(0, 0, w, h);
  const d = img.data;
  let gris = new Float32Array(w * h);
  for (let i = 0; i < gris.length; i++) gris[i] = 0.3 * d[i * 4] + 0.59 * d[i * 4 + 1] + 0.11 * d[i * 4 + 2];
  // Media en un cuadrado de radio r alrededor de cada punto, con sumas acumuladas.
  const media = (g, r) => {
    const s = new Float64Array((w + 1) * (h + 1));
    for (let y = 0; y < h; y++) for (let i = 0, f = 0; i < w; i++) { f += g[y * w + i]; s[(y + 1) * (w + 1) + i + 1] = s[y * (w + 1) + i + 1] + f; }
    const m = new Float32Array(w * h);
    for (let y = 0; y < h; y++) {
      const a = Math.max(0, y - r) * (w + 1);
      const b = Math.min(h, y + r + 1) * (w + 1);
      const n = (b - a) / (w + 1);
      for (let i = 0; i < w; i++) {
        const l = Math.max(0, i - r);
        const e = Math.min(w, i + r + 1);
        m[y * w + i] = (s[b + e] - s[a + e] - s[b + l] + s[a + l]) / (n * (e - l));
      }
    }
    return m;
  };
  for (let n = 0; n < suave; n++) gris = media(gris, 1);
  const fondo = media(gris, Math.round(w / 40));
  for (let i = 0; i < gris.length; i++) {
    const v = Math.max(0, Math.min(255, ((gris[i] / (fondo[i] + 1) - 0.55) / 0.35) * 255));
    d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = v;
  }
  x.putImageData(img, 0, 0);
  return c;
}

async function leerTexto(foto, suave, avance, modo = '4') {
  const w = await vigilar(ESPERA.cargar, null, abrirLector);
  const limpia = await limpiarFoto(foto, { suave });
  await w.setParameters({ tessedit_pageseg_mode: modo });
  return (await vigilar(ESPERA.leer, avance, () => w.recognize(limpia, { rotateAuto: true }))).data.text;
}

/** Lee el ticket y, si falta la fecha o el importe, lo intenta de otras maneras para rellenar huecos. */
export async function leerTicket(foto, hoy, avance, devolucion) {
  const uno = datosDelTicket(await leerTexto(foto, 2, avance), hoy, devolucion);
  if (uno.fecha_compra && uno.importe !== null) return uno;
  try {
    const dos = datosDelTicket(await leerTexto(foto, 1, avance), hoy, devolucion);
    for (const k of Object.keys(dos)) if (uno[k] === null || uno[k] === undefined || uno[k] === '' || uno[k].length === 0) uno[k] = dos[k];
    // Leer el papel como un solo bloque (6) recupera a veces la columna de precios, pero falla más en lo demás: solo el importe.
    if (uno.importe === null) uno.importe = datosDelTicket(await leerTexto(foto, 2, avance, '6'), hoy, uno.devolucion).importe;
  } catch (e) { console.warn(e); cerrarLector(); }
  return uno;
}

const llano = (s) => s.toUpperCase().normalize('NFD').replace(/\p{M}/gu, '');
const MES = { ENE: 1, FEB: 2, MAR: 3, ABR: 4, MAY: 5, JUN: 6, JUL: 7, AGO: 8, SEP: 9, SET: 9, OCT: 10, NOV: 11, DIC: 12 };

function fechaValida(d, m, a, hoy) {
  if (a < 100) a += 2000;
  const f = `${a}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  const x = new Date(`${f}T00:00:00Z`);
  return a >= 2000 && !Number.isNaN(x.getTime()) && x.toISOString().slice(0, 10) === f && f <= hoy ? f : null;
}

/** Un ticket de devolución lo dice; uno de compra solo habla de plazos o condiciones para devolver. */
export const pareceDevolucion = (texto) => llano(texto).split('\n').some((l) => (/\b(DEVOLUCION|REEMBOLSO|DEVUELTO|REEMBOLSADO|RECTIFICATIVA)\b/.test(l) || /\b(TICKET|FACTURA|VALE) DE ABONO\b/.test(l))
  && !/HASTA|PLAZO|\bDIAS?\b|CAMBIO|\bPARA\b|\bSIN\b|\bNO\b|\bLA DEVOL|\bSU DEVOL|POLITICA|CONDICION|ADMIT|ACEPT|PRESENT|ANTES|DERECHO/.test(l));

export function fechaDelTicket(texto, hoy, devolucion = false) {
  const candidatas = [];
  for (const l of llano(texto).split('\n')) {
    let puntos = 0;
    if (/FECHA/.test(l) || (devolucion ? /DEVOLUCION/ : /COMPRA/).test(l)) puntos += 2;
    if (devolucion && /COMPRA|ORIGINAL|VENTA/.test(l)) puntos -= 7;
    if (/\b\d{1,2}[:.]\d{2}\b/.test(l.replace(/\d{1,4}[/.-]\d{1,2}[/.-]\d{1,4}/, ''))) puntos += 1; // va con la hora
    if (/CADUC|CAMBIO|HASTA|VALID|PLAZO|VENC|GARANT|NACIM/.test(l) || (!devolucion && /DEVOL/.test(l))) puntos -= 5;
    const poner = (f) => f && candidatas.push([puntos, f]);
    for (const m of l.matchAll(/(?<![\d/.-])(\d{1,2}) ?[/.-] ?(\d{1,2}) ?[/.-] ?(\d{4}|\d{2})(?![\d/-])/g)) poner(fechaValida(+m[1], +m[2], +m[3], hoy));
    for (const m of l.matchAll(/(?<!\d)(20\d{2})[/.-](\d{1,2})[/.-](\d{1,2})(?!\d)/g)) poner(fechaValida(+m[3], +m[2], +m[1], hoy));
    for (const m of l.matchAll(/(?<!\d)(\d{1,2})[ /.-]*(?:DE )?(ENE|FEB|MAR|ABR|MAY|JUN|JUL|AGO|SEP|SET|OCT|NOV|DIC)[A-Z]*[ /.-]*(?:DEL? )?(20\d{2}|\d{2})(?!\d)/g)) poner(fechaValida(+m[1], MES[m[2]], +m[3], hoy));
  }
  candidatas.sort((a, b) => b[0] - a[0]); // estable: a igualdad, la primera del ticket
  return candidatas[0]?.[0] > -3 ? candidatas[0][1] : null;
}

const PRECIO = /(-?\d{1,3}(?:[. ]\d{3})+|-?\d+) ?[,.] ?(\d{2})(?!\d)/g;
const precios = (l) => [...l.matchAll(PRECIO)].map((m) => Number(`${m[1].replace(/[. ]/g, '')}.${m[2]}`));

const TIENDAS = ['Mercadona', 'Carrefour', 'Lidl', 'Aldi', 'Consum', 'Eroski', 'Alcampo', 'Hipercor', 'El Corte Inglés', 'MediaMarkt', 'Media Markt', 'Fnac', 'PcComponentes',
  'Worten', 'Apple', 'Ikea', 'Leroy Merlin', 'Bricomart', 'Obramat', 'Bricodepot', 'Brico Depot', 'Bauhaus', 'Zara Home', 'Zara', 'Mango', 'Primark', 'H&M', 'Pull&Bear', 'Bershka', 'Stradivarius',
  'Massimo Dutti', 'Oysho', 'Lefties', 'Cortefiel', 'Springfield', 'Kiabi', 'Decathlon', 'Sprinter', 'JD Sports', 'Foot Locker', 'Conforama', 'Maisons du Monde', 'Amazon', 'Druni', 'Primor',
  'Sephora', 'Douglas', 'Toys R Us', 'Juguettos', 'Drim', 'Game', 'Casa del Libro', 'Norauto', 'Feu Vert', 'Kiwoko', 'Tiendanimal', 'Milar', 'Euronics', 'Tien21', 'Expert', 'Cash Converters', 'Dia', 'Repsol', 'Cepsa'];
const SOLO_CONSUMO = /^(Mercadona|Consum|Aldi|Dia|Repsol|Cepsa)$/;

const NO_ARTICULO = /TOTAL|IVA|I\.V\.A|BASE|CUOTA|CAMBIO|ENTREGAD|EFECTIVO|TARJETA|VISA|MASTER|IMPORTE|PAGAR|PAGADO|A PAGAR|DESCUENTO|DTO|AHORRO|REDONDEO|FECHA|TEL|CIF|NIF|EUROS?$|OPERACION|SALDO|PUNTOS|BOLSA|DEVOL|DEVUELT|REEMBOL|ORIGINAL/;

/** Datos que se pueden sacar del texto impreso. Lo que no se encuentra queda vacío. */
export function datosDelTicket(texto, hoy, forzarDevolucion = false) {
  const lineas = texto.split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
  const L = lineas.map(llano);
  const todo = L.join('\n');
  const junto = todo.replace(/ /g, '');

  const sumar = (re) => L.flatMap((l) => (re.test(l) && !/SUB ?TOTAL|IVA|BASE|AHORR|DESC|ARTIC|ORIGINAL/.test(l) ? precios(l) : []));
  let totales = sumar(/TOTAL|A PAGAR|IMPORTE/);
  const devolucion = forzarDevolucion || pareceDevolucion(texto) || (totales.length > 0 && Math.max(...totales) < 0);
  if (devolucion) totales = (totales.length ? totales : sumar(/DEVUELT|DEVOLVER|DEVOLUCION|REEMBOLS/)).map(Math.abs);
  const importe = totales.length ? Math.max(...totales) : null;

  const marca = todo.match(/\b(VISA|MASTERCARD|MASTER CARD|MAESTRO|AMEX|AMERICAN EXPRESS)\b/)?.[1];
  const conTarjeta = marca || /TARJETA|CONTACTLESS|DATAFONO|[*X]{4,} ?\d{4}\b/.test(todo.replace(/TARJETA (REGALO|CLIENTE|SOCIO|FIDELI\w*)/g, ''));
  const enEfectivo = /EFECTIVO|METALICO|ENTREGAD/.test(todo);
  const clase = todo.match(/\b(DEBITO|CREDITO|DEBIT|CREDIT)\b/)?.[1];
  const nombreMarca = { VISA: 'Visa', MAESTRO: 'Maestro', AMEX: 'American Express', 'AMERICAN EXPRESS': 'American Express' }[marca] || (marca ? 'Mastercard' : '');

  const conocida = TIENDAS.find((t) => {
    const n = llano(t);
    return n.length >= 6 ? junto.includes(n.replace(/ /g, '')) : L.slice(0, 6).some((l) => new RegExp(`(^|[^A-Z])${n}([^A-Z]|$)`).test(l));
  });
  const cabecera = lineas.slice(0, 5).find((l, i) => (L[i].match(/[A-Z]/g) || []).length >= 4 && !/\d{4}|TICKET|FACTURA|FECHA|CIF|NIF|TEL|CALLE|C\/|AVDA|PLAZA|WWW|BIENVENID/.test(L[i]));

  const articulos = [];
  lineas.forEach((l, i) => {
    if (NO_ARTICULO.test(L[i]) || !precios(l).length) return;
    const n = l.replace(PRECIO, ' ').replace(/^\W*\d+\s*(x|uds?\.?|u\.)?\s+/i, '').replace(/[€*%|_~"«»=]+/g, ' ').replace(/\s\d+(\s|$)/g, ' ')
      .replace(/(\s+[A-Z]?)$/i, '').replace(/\s+/g, ' ').trim().toLowerCase();
    if ((n.match(/\p{L}/gu) || []).length >= 4 && !articulos.includes(n)) articulos.push(n);
  });

  return {
    fecha_compra: fechaDelTicket(texto, hoy, devolucion), importe,
    forma_pago: conTarjeta ? 'tarjeta' : devolucion && /\bVALE\b|TARJETA (REGALO|ABONO)/.test(todo) ? 'vale' : enEfectivo ? 'efectivo' : null,
    tipo_tarjeta: conTarjeta ? [nombreMarca, clase && (clase.startsWith('DEB') ? 'débito' : 'crédito')].filter(Boolean).join(' ').replace(/^./, (c) => c.toUpperCase()) : '',
    comercio: conocida?.replace('Media Markt', 'MediaMarkt') || cabecera || '',
    articulos: articulos.slice(0, 60),
    // El día de la compra, si el ticket de devolución lo pone: ayuda a encontrar la compra.
    ...(devolucion && { devolucion: true, fecha_original: fechaDelTicket(lineas.filter((l, i) => /COMPRA|ORIGINAL|VENTA/.test(L[i])).join('\n'), hoy) }),
  };
}

/** Une lo leído y lo dicho: manda la voz, salvo en la fecha, que manda el ticket. */
export function unir(leido, voz, hoy) {
  const v = interpretarVoz(leido.devolucion ? quitarDevolucion(voz) : voz);
  if (leido.devolucion && /\bvale\b|tarjeta regalo/i.test(voz)) { v.forma_pago = 'vale'; v.tipo_tarjeta = ''; }
  const primero = leido.articulos[0] || '';
  const comercio = v.comercio || leido.comercio;
  const forma_pago = v.forma_pago || leido.forma_pago;
  return {
    ...(leido.devolucion && { tipo: 'devolucion', dicho: v.producto, fecha_original: leido.fecha_original || null }),
    producto: v.producto || (primero && primero[0].toUpperCase() + primero.slice(1)),
    articulos: leido.articulos,
    comercio,
    fecha_compra: leido.fecha_compra || fechaDicha(voz, hoy),
    importe: leido.importe,
    forma_pago,
    tipo_tarjeta: forma_pago === 'tarjeta' ? v.tipo_tarjeta || leido.tipo_tarjeta : '',
    garantia_indicada_meses: v.garantia_indicada_meses,
    categoria: v.categoria === 'bien_nuevo' && SOLO_CONSUMO.test(comercio) ? 'sin_garantia' : v.categoria,
  };
}

/** avance(0..1) informa de la lectura. sinLeer indica que la foto no se ha podido leer. */
export async function analizar(foto, voz, hoy, avance, devolucion = false) {
  devolucion ||= hablaDeDevolucion(voz);
  let sinLeer = false;
  let leido = { articulos: [], fecha_compra: null, importe: null, forma_pago: null, tipo_tarjeta: '', comercio: '', devolucion };
  try { leido = await leerTicket(foto, hoy, avance, devolucion); } catch (e) { console.warn('Sin lectura', e); cerrarLector(); sinLeer = true; }
  return { ...unir(leido, voz, hoy), sinLeer };
}
