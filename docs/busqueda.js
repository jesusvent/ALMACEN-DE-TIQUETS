// Búsqueda de tickets a partir de una frase normal, dicha o escrita.
// interpretarBusqueda() saca los criterios (qué, cuándo, cómo se pagó) y buscar() los aplica.
import { esDevolucion, estadoGarantia, fechaES } from './logica.js';

const limpiar = (s) => s.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');

/** Raíz aproximada: suéteres/suéter, zapatos/zapato, electrónica/electrónico. */
export function raiz(p) {
  let r = p.replace(/y$/, 'i');
  if (r.length > 3) r = r.replace(/s$/, '');
  if (r.length > 4) r = r.replace(/[aeo]$/, '');
  return r;
}
const raices = (s) => (limpiar(s).match(/[a-z0-9]+/g) || []).map(raiz);

const VACIAS = new Set(raices(`a al algo algun alguna alguno ano anos aquel aquella articulo articulos
  busca buscame buscar buscarme busco compra comprada compradas comprado comprados compramos compre con creo cual cuando
  de del dame desde donde durante e el ella en encuentra encuentrame encontrar enseñame entre era es esa ese eso esta este esto estaba
  fue garantia ha habia hace hasta hay hemos he hoy la las le lo los me mes meses mi mis mostrar muestrame necesito no nos nuestra nuestro
  o para pasada pasado pagada pagado pagadas pagados por porque producto que quiero recuerdo saber se sea si sin sobre su tarjeta tenia tengo
  ticket tickets tiene todo todos tiquet tique un una unas uno unos y ya yo`));

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const NUM = { un: 1, uno: 1, una: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10 };
// [expresión, inicio, fin, el fin cae en el año siguiente]
const EPOCAS = [
  [/\b(navidad(es)?|nochebuena|nochevieja|reyes)\b/, '12-01', '01-07', 1],
  [/\bblack friday\b/, '11-15', '11-30', 0],
  [/\bprimavera\b/, '03-20', '06-21', 0],
  [/\bverano\b/, '06-20', '09-23', 0],
  [/\botono\b/, '09-22', '12-22', 0],
  [/\binvierno\b/, '12-20', '03-21', 1],
  ...MESES.map((m, i) => [new RegExp(`\\b${m}\\b`), `${String(i + 1).padStart(2, '0')}-01`, `${String(i + 1).padStart(2, '0')}-31`, 0]),
];
const PRIMER_ANIO = 2000;

function sacarFechas(t, hoy) {
  const este = Number(hoy.slice(0, 4));
  let resto = t;
  let de = null;
  let a = null;
  const tomar = (re, f) => { const m = resto.match(re); if (m) { f(m); resto = resto.replace(m[0], ' '); } return m; };
  const A = '((?:19|20)\\d\\d)';
  tomar(new RegExp(`\\bentre (?:el )?${A} y (?:el )?${A}\\b`), (m) => { de = +m[1]; a = +m[2]; })
    || tomar(new RegExp(`\\b(?:desde|a partir de)(?: el| del)?(?: ano)? ${A}\\b`), (m) => { de = +m[1]; a = este; });
  tomar(new RegExp(`\\b(?:hasta|antes de)(?: el| del)?(?: ano)? ${A}\\b`), (m) => { de ??= PRIMER_ANIO; a = +m[1] - (m[0].startsWith('antes') ? 1 : 0); });
  if (de === null) {
    tomar(new RegExp(`\\b${A}\\b`), (m) => { de = a = +m[1]; })
      || tomar(/\bano pasado\b/, () => { de = a = este - 1; })
      || tomar(/\beste ano\b/, () => { de = a = este; })
      || tomar(/\bhace (\d+|[a-z]+) anos?\b/, (m) => { const n = Number(m[1]) || NUM[m[1]]; if (n) de = a = este - n; });
  }
  const periodos = [];
  for (const [re, ini, fin, salta] of EPOCAS) {
    if (!re.test(resto)) continue;
    resto = resto.replace(re, ' ');
    for (let y = de ?? PRIMER_ANIO; y <= (a ?? este); y++) periodos.push({ desde: `${y}-${ini}`, hasta: `${y + salta}-${fin}` });
  }
  if (!periodos.length && de !== null) periodos.push({ desde: `${de}-01-01`, hasta: `${a}-12-31` });
  return { periodos, resto };
}

// Productos que se muestran como relacionados. Para añadir más, basta con otra línea.
const PARECIDOS = [
  ['sueter', 'jersey', 'pulover', 'chaleco', 'sudadera', 'cardigan', 'rebeca'],
  ['mirilla', 'videoportero', 'timbre', 'portero automatico', 'camara puerta'],
  ['televisor', 'television', 'tele', 'smart tv', 'tv'],
  ['movil', 'telefono', 'smartphone', 'iphone'],
  ['ordenador', 'portatil', 'pc', 'macbook'],
  ['frigorifico', 'nevera', 'congelador', 'combi'],
  ['zapatos', 'zapatillas', 'botas', 'deportivas', 'sandalias'],
  ['pantalon', 'vaqueros', 'tejanos', 'jeans'],
  ['chaqueta', 'abrigo', 'cazadora', 'anorak', 'parka'],
  ['auriculares', 'cascos', 'airpods'],
  ['aspiradora', 'aspirador', 'robot aspirador', 'roomba'],
  ['gafas', 'lentes'],
  ['reloj', 'smartwatch', 'pulsera actividad'],
  ['altavoz', 'barra de sonido', 'bafle'],
  ['tablet', 'ipad', 'ebook', 'kindle'],
  ['consola', 'playstation', 'nintendo', 'xbox', 'mando'],
  ['taladro', 'atornillador', 'destornillador electrico'],
  ['cafetera', 'nespresso', 'dolce gusto'],
  ['microondas', 'horno', 'freidora'],
  ['lavadora', 'secadora', 'lavavajillas'],
  ['colchon', 'somier', 'canape', 'almohada'],
  ['sofa', 'sillon', 'butaca'],
  ['lampara', 'bombilla', 'foco', 'flexo'],
  ['ventilador', 'aire acondicionado', 'climatizador'],
  ['estufa', 'calefactor', 'radiador'],
  ['bicicleta', 'bici', 'patinete'],
  ['bolso', 'mochila', 'maleta', 'cartera'],
  ['camisa', 'blusa', 'polo', 'camiseta'],
  ['vestido', 'falda'],
  ['colonia', 'perfume'],
  ['router', 'wifi', 'repetidor'],
  ['impresora', 'toner', 'cartucho'],
];

/** Si la frase nombra a alguien de la familia («qué ha comprado Luis»), lo separa del resto. */
function sacarPersona(t, nombres) {
  for (const nombre of [...nombres].sort((a, b) => b.length - a.length)) {
    const n = limpiar(nombre).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (!n) continue;
    // Julio, Abril o Reyes también son fechas: solo son personas detrás de «por», «compró»…
    const esFecha = EPOCAS.some(([re]) => re.test(limpiar(nombre)));
    const re = new RegExp(`(?<![a-z0-9])((?:por|compro|comprado|subio|subido|devolvio|devuelto)\\s+)${esFecha ? '' : '?'}(?:(?:mi|la|el)\\s+)?${n}(?![a-z0-9])`);
    const m = t.match(re);
    if (m) return { persona: nombre, resto: t.replace(m[0], /^devol|^devuel/.test(m[1] || '') ? ' devuelto ' : ' ') };
  }
  return { persona: '', resto: t };
}

/** nombres: los de las personas que han subido tickets. */
export function interpretarBusqueda(frase, hoy, nombres = []) {
  const { persona, resto: sinPersona } = sacarPersona(limpiar(frase), nombres);
  const { periodos, resto } = sacarFechas(sinPersona, hoy);
  let t = resto.replace(/\b(subid[oa]s?|subio)\b/g, ' ');
  let forma_pago = null;
  if (/\b(en|con) (efectivo|metalico)\b/.test(t)) { forma_pago = 'efectivo'; t = t.replace(/\b(efectivo|metalico)\b/, ' '); }
  else if (/\b(con|por) (la |mi )?tarjeta\b/.test(t)) forma_pago = 'tarjeta';
  else if (/\btarjeta\b/.test(t)) t = t.replace(/\btarjeta\b/, 'tarjetas_');
  const en_garantia = /\b(en|con|tenga|tiene|tienen) garantia\b/.test(t) && !/\bsin garantia\b/.test(t);
  const devueltos = /\b(devuelt|devolu|devolvi|reembols)/.test(t);
  if (devueltos) t = t.replace(/\b(me han |hemos |he |han )?(devuelt|devolu|devolvi|reembols)\w*/g, ' ');
  const palabras = (t.match(/[a-z0-9_]+/g) || []).filter((p) => p === 'tarjetas_' || !VACIAS.has(raiz(p))).map((p) => p.replace('tarjetas_', 'tarjeta'));
  const relacionados = PARECIDOS.filter((g) => g.some((x) => palabras.map(raiz).includes(raiz(x)))).flat();
  return { principales: palabras.length ? [palabras.join(' ')] : [], relacionados, periodos, comercio: '', forma_pago, en_garantia, devueltos, persona };
}

/** Iguales salvo una letra cambiada, de más o de menos: errores del dictado o de la lectura. */
function casiIgual(a, b) {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  return a.slice(i + 1) === b.slice(i + 1) || a.slice(i) === b.slice(i + 1) || a.slice(i + 1) === b.slice(i);
}
const casa = (buscada, palabras) => palabras.some((p) => p === buscada || (buscada.length >= 6 && (p.startsWith(buscada) || casiIgual(buscada, p))));

/** Devuelve { encontrados, relacionados }, cada uno de más a menos parecido y luego por fecha. */
export function buscar(tickets, c, hoy) {
  const frases = c.principales.map(raices).filter((f) => f.length);
  const otras = c.relacionados.map(raices).filter((f) => f.length);
  const tienda = raices(c.comercio || '');
  const encontrados = [];
  const relacionados = [];
  for (const t of tickets) {
    if (c.en_garantia && !['ok', 'pronto'].includes(estadoGarantia(t, hoy).clase)) continue;
    if (c.persona && limpiar(t.subido_por || '') !== limpiar(c.persona)) continue;
    if (c.devueltos && !esDevolucion(t) && !t.devoluciones?.length) continue;
    const texto = raices([t.producto, ...(t.articulos || []), t.comercio, t.tipo_tarjeta || '', t.transcripcion || ''].join(' '));
    const comercio = raices(t.comercio);
    const detalles = (!c.periodos.length || c.periodos.some((p) => t.fecha_compra >= p.desde && t.fecha_compra <= p.hasta))
      && (!c.forma_pago || !t.forma_pago || t.forma_pago === c.forma_pago)
      && tienda.every((p) => casa(p, comercio));
    // Parte de la mejor frase que aparece en el ticket (1 = entera). La primera palabra suele ser el objeto y pesa más.
    const parte = Math.max(0, ...frases.map((f) => {
      const peso = (i) => (i === 0 ? 2 : 1);
      return f.reduce((s, p, i) => s + (casa(p, texto) ? peso(i) : 0), 0) / f.reduce((s, _, i) => s + peso(i), 0);
    }));
    const parecido = otras.some((f) => f.every((p) => casa(p, texto)));
    if (!frases.length ? detalles : parte === 1 && detalles) encontrados.push([1, t]);
    else if (frases.length && (parte > 0 || parecido)) relacionados.push([Math.max(parte, parecido ? 0.6 : 0) + (detalles ? 1 : 0), t]);
  }
  const orden = (l) => l.sort((x, y) => y[0] - x[0] || y[1].fecha_compra.localeCompare(x[1].fecha_compra)).map((x) => x[1]);
  const r = { encontrados: orden(encontrados), relacionados: orden(relacionados) };
  // Una compra trae sus devoluciones, y una devolución su compra.
  const pareja = r.encontrados.flatMap((t) => [t.compra, ...(t.devoluciones || [])]).filter((t) => t && !r.encontrados.includes(t));
  r.relacionados = [...new Set([...pareja, ...r.relacionados])];
  return r;
}

/** Parecido (0 a 1) entre dos artículos escritos de forma distinta: «bufanda» y «bufanda lana gris». */
export function parecidoArticulo(a, b) {
  const [x, y] = [a, b].map((s) => [...new Set(raices(s))].filter((p) => p.length > 2 && !/^\d+$/.test(p) && !VACIAS.has(p)));
  if (!x.length || !y.length) return 0;
  const [corto, largo] = x.length <= y.length ? [x, y] : [y, x];
  return corto.filter((p) => casa(p, largo)).length / corto.length;
}
export const mismoArticulo = (a, b) => parecidoArticulo(a, b) >= 0.6;

/** El mismo tipo de cosa con otro nombre: «suéter» y «jersey punto». */
export const articuloPariente = (a, b) => PARECIDOS.some((g) => [a, b].every((s) => g.some((x) => raices(x).every((p) => raices(s).includes(p)))));

/** Los artículos de una compra. El nombre que se le dio solo se añade si no es uno de los leídos. */
export function articulosDe(t) {
  const l = t.articulos || [];
  return !t.producto || l.some((a) => mismoArticulo(a, t.producto) || articuloPariente(a, t.producto)) ? l : [t.producto, ...l];
}

/** Compras ordenadas de más a menos probable para una devolución; segura indica si la primera se puede proponer. */
export function comprasPosibles(dev, tickets) {
  const suyos = [dev.dicho ?? dev.producto, ...(dev.articulos || [])].filter(Boolean);
  const tienda = raices(dev.comercio || '');
  const l = tickets.filter((t) => !esDevolucion(t) && t.id !== dev.id && (!dev.fecha_compra || t.fecha_compra <= dev.fecha_compra)).map((t) => {
    const otra = raices(t.comercio);
    let p = 0;
    if (tienda.length && (tienda.every((x) => casa(x, otra)) || otra.every((x) => casa(x, tienda)))) p += 2;
    if (suyos.some((s) => [t.producto, ...(t.articulos || [])].some((a) => mismoArticulo(s, a)))) p += 3;
    if (dev.fecha_original && dev.fecha_original === t.fecha_compra) p += 3;
    if (t.devoluciones?.some((d) => d.devuelto_todo && d.id !== dev.id)) p -= 3;
    return [p, t];
  }).sort((a, b) => b[0] - a[0] || b[1].fecha_compra.localeCompare(a[1].fecha_compra));
  return { compras: l.map((x) => x[1]), segura: l[0]?.[0] >= 3 };
}

/** Explica cómo se ha entendido la petición. */
export function describir(c) {
  const p = c.periodos;
  return [
    c.principales.join(', '),
    c.comercio && `en ${c.comercio}`,
    p.length === 1 && `del ${fechaES(p[0].desde)} al ${fechaES(p[0].hasta)}`,
    p.length > 1 && `en ${p.length} periodos, desde el ${fechaES(p.map((x) => x.desde).sort()[0])}`,
    c.forma_pago && (c.forma_pago === 'tarjeta' ? 'con tarjeta' : 'en efectivo'),
    c.en_garantia && 'en garantía',
    c.devueltos && 'devoluciones',
    c.persona && `subido por ${c.persona}`,
  ].filter(Boolean).join(', ');
}
