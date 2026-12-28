import { datos, enNube, mensajeError } from './datos.js';
import { CATEGORIAS, PAGOS, REEMBOLSOS, camposQueFaltan, devueltaDelTodo, esDevolucion, estadoGarantia, euros, fechaES, hoyLocal, reembolsado, relacionar, resolverGarantia, textoMeses } from './logica.js';
import { escuchar, hayVoz } from './voz.js';
import { analizar, prepararLector } from './lectura.js';
import { crearExcel } from './excel.js';
import { articuloPariente, articulosDe, buscar, comprasPosibles, describir, interpretarBusqueda, mismoArticulo } from './busqueda.js';

const vista = document.getElementById('vista');
const nav = document.getElementById('nav');
let sesion = null;
let familia = null;
let recienCreada = false;
let turno = 0; // evita que una carga lenta pinte encima de otra pantalla
let alSalir = [];

// --- Utilidades ---------------------------------------------------------------
function h(etq, props = {}, ...hijos) {
  const e = document.createElement(etq);
  for (const [k, v] of Object.entries(props)) {
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k in e && k !== 'list') e[k] = v;
    else e.setAttribute(k, v);
  }
  e.append(...hijos.flat().filter((x) => x !== null && x !== undefined && x !== false));
  return e;
}
const boton = (texto, onclick, clase = '') => h('button', { type: 'button', className: `b ${clase}`, onclick }, texto);

let relojAviso;
function avisar(texto) {
  const a = document.getElementById('aviso');
  a.textContent = texto;
  a.hidden = false;
  clearTimeout(relojAviso);
  relojAviso = setTimeout(() => { a.hidden = true; }, 5000);
}

/** Ejecuta algo lento con el botón bloqueado y muestra el error si falla. */
async function ocupar(b, texto, f) {
  const antes = b.textContent;
  b.disabled = true;
  b.textContent = texto;
  try { return await f(); } catch (e) { console.error(e); avisar(mensajeError(e)); } finally { b.disabled = false; b.textContent = antes; }
}

function pantalla(nombre, ...hijos) {
  alSalir.forEach((f) => f());
  alSalir = [];
  turno++;
  nav.hidden = !(sesion || !enNube) || (enNube && !familia);
  for (const b of nav.children) b.toggleAttribute('aria-current', b.dataset.ir === nombre);
  vista.replaceChildren(...hijos.flat().filter(Boolean));
  scrollTo(0, 0);
}

function ponerFoto(img, blob) {
  const url = URL.createObjectURL(blob);
  img.src = url;
  alSalir.push(() => URL.revokeObjectURL(url));
}

async function reducirFoto(fichero) {
  let bmp;
  try { bmp = await createImageBitmap(fichero, { imageOrientation: 'from-image' }); } catch { throw new Error('No se puede abrir esa imagen. Prueba con otra foto.'); }
  const k = Math.min(1, 1800 / Math.max(bmp.width, bmp.height));
  const c = h('canvas', { width: Math.round(bmp.width * k), height: Math.round(bmp.height * k) });
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close();
  return new Promise((ok, mal) => c.toBlob((b) => (b ? ok(b) : mal(new Error('No se puede preparar la foto.'))), 'image/jpeg', 0.75));
}

// --- Lista ----------------------------------------------------------------------
async function verLista() {
  pantalla('lista', h('p', { className: 'suave' }, 'Cargando tickets…'));
  const mio = turno;
  let tickets;
  try { tickets = relacionar(await datos.listar()); } catch (e) {
    if (mio === turno) vista.replaceChildren(h('p', {}, mensajeError(e)), boton('Reintentar', verLista));
    return;
  }
  if (mio !== turno) return;

  const hoy = hoyLocal();
  const nombres = [...new Set(tickets.map((t) => t.subido_por).filter(Boolean))];
  const zona = h('div');
  let criterios = null; // los de la última frase completa; null mientras se escribe
  const plano = (x) => x.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
  const fila = (t) => {
    const e = estadoGarantia(t, hoy);
    return h('li', {}, h('button', { type: 'button', onclick: () => verFicha(t) },
      h('strong', {}, esDevolucion(t) ? `Devolución: ${t.producto}` : t.producto),
      h('span', { className: 'num' }, t.importe != null ? `${esDevolucion(t) ? '−' : ''}${euros(t.importe)}` : ''),
      h('span', { className: 'suave' }, `${t.comercio}, ${fechaES(t.fecha_compra)}${t.subido_por ? `, ${t.subido_por}` : ''}`),
      h('span', { className: `suave num ${e.clase}` }, e.texto),
      t.devoluciones?.length > 0 && !devueltaDelTodo(t) && h('span', { className: 'suave parte' }, `Devuelto en parte: ${t.devoluciones.map((d) => `${d.producto} (${fechaES(d.fecha_compra)})`).join('; ')}`)));
  };
  const grupo = (titulo, l) => (l.length ? [titulo && h('h3', {}, titulo), h('ul', { className: 'lista' }, l.map(fila))] : []);
  const texto = (x) => h('p', { className: 'suave' }, x);
  const pintar = () => {
    const base = tickets.filter({
      todos: () => true,
      garantia: (t) => ['ok', 'pronto'].includes(estadoGarantia(t, hoy).clase),
      devoluciones: (t) => esDevolucion(t) || t.devoluciones.length > 0,
    }[filtro.value]);
    const frase = entrada.value.trim();
    let nodos;
    if (!tickets.length) nodos = [texto('Todavía no hay tickets. Haz una foto al primero y cuenta de qué es.')];
    else if (!frase) nodos = base.length ? grupo('', base) : [texto(filtro.value === 'garantia' ? 'No hay tickets en garantía.' : 'No hay ninguna devolución.')];
    else {
      const c = criterios || interpretarBusqueda(frase, hoy, nombres);
      const r = buscar(base, c, hoy);
      if (!criterios) { // mientras se escribe, también valen las palabras a medias
        const a = plano(frase);
        const medias = base.filter((t) => !r.encontrados.includes(t) && plano([t.producto, ...(t.articulos || []), t.comercio, t.tipo_tarjeta || '', t.subido_por || '', fechaES(t.fecha_compra)].join(' ')).includes(a));
        r.encontrados.push(...medias);
        r.relacionados = r.relacionados.filter((t) => !medias.includes(t));
      }
      const entendido = describir(c);
      nodos = [criterios && entendido && texto(`He buscado: ${entendido}.`),
        !r.encontrados.length && texto(r.relacionados.length ? 'No hay ninguno que coincida del todo, pero estos se parecen.' : 'No he encontrado ningún ticket parecido. Prueba con otras palabras.'),
        ...grupo('Encontrados', r.encontrados), ...grupo('Relacionados', r.relacionados)];
    }
    zona.replaceChildren(...nodos.flat().filter(Boolean));
  };
  const lanzar = () => {
    const frase = entrada.value.trim();
    criterios = frase ? interpretarBusqueda(frase, hoy, nombres) : null;
    pintar();
  };
  const entrada = h('input', { type: 'search', enterKeyHint: 'search', placeholder: 'Suéter comprado en Navidad', oninput: () => { criterios = null; pintar(); } });
  const filtro = h('select', { onchange: pintar }, h('option', { value: 'todos' }, 'Todos los tickets'), h('option', { value: 'garantia' }, 'Solo en garantía'), h('option', { value: 'devoluciones' }, 'Compras con devolución'));
  let oido = null;
  const mic = boton('Buscar hablando', () => {
    if (oido) { oido.parar(); return; }
    try {
      oido = escuchar({
        unaFrase: true,
        alTexto: (t) => { entrada.value = t; },
        alTerminar: (t, error) => {
          oido = null;
          if (mio !== turno) return;
          mic.textContent = 'Buscar hablando';
          mic.classList.remove('oyendo');
          if (error) avisar(error);
          if (t) { entrada.value = t; lanzar(); }
        },
      });
      mic.textContent = 'Escuchando… di qué buscas';
      mic.classList.add('oyendo');
    } catch { oido = null; avisar('No se ha podido abrir el micrófono.'); }
  });
  alSalir.push(() => oido?.parar());
  vista.replaceChildren(
    ...[!enNube && h('p', { className: 'nota' }, 'Modo de prueba: los tickets se guardan solo en este dispositivo, sin compartir.'),
      tickets.length > 0 && hayVoz && mic,
      tickets.length > 0 && h('form', { role: 'search', onsubmit: (e) => { e.preventDefault(); entrada.blur(); lanzar(); } }, h('label', {}, 'Buscar un artículo', entrada)),
      tickets.length > 0 && h('label', {}, 'Mostrar', filtro),
      tickets.length > 0 && h('div', {}, boton('Descargar todo en Excel', (e) => {
        const b = e.currentTarget;
        ocupar(b, 'Preparando Excel…', () => descargar(tickets, b));
      })),
      zona,
      h('div', { className: 'fijo' }, elegirFoto('foto', 'Añadir foto de un ticket', verNuevo))].filter(Boolean));
  pintar();
}

function elegirFoto(id, etiqueta, alElegir) {
  const input = h('input', { type: 'file', accept: 'image/*', id, onchange: async () => {
    const f = input.files[0];
    input.value = '';
    if (!f) return;
    try { alElegir(await reducirFoto(f)); } catch (e) { avisar(mensajeError(e)); }
  } });
  return [input, h('label', { htmlFor: id, className: 'b p' }, etiqueta)];
}

async function descargar(tickets, b) {
  const { datos: bytes, sinFoto } = await crearExcel(tickets, async (t) => {
    const blob = await datos.foto(t);
    const b = await createImageBitmap(blob);
    const r = { datos: await blob.arrayBuffer(), ancho: b.width, alto: b.height };
    b.close();
    return r;
  });
  const f = new File([bytes], `tickets-${hoyLocal()}.xlsx`, { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  if (sinFoto) avisar(`${sinFoto} ${sinFoto === 1 ? 'foto no se ha podido' : 'fotos no se han podido'} incluir.`);
  // En iPhone y iPad se guarda desde el menú de compartir («Guardar en Archivos»). Solo se abre justo después
  // de un toque y preparar el Excel tarda, así que se ofrece un segundo botón.
  const esApple = /iPhone|iPad/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (esApple && navigator.canShare?.({ files: [f] })) {
    b.parentElement.querySelector('.listo')?.remove();
    b.after(boton('Excel listo: toca para guardarlo', async () => {
      try { await navigator.share({ files: [f] }); } catch (e) { if (e.name !== 'AbortError') avisar('No se ha podido guardar. Inténtalo otra vez.'); }
    }, 'p listo'));
    return;
  }
  const url = URL.createObjectURL(f);
  h('a', { href: url, download: f.name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
  if (!sinFoto) avisar('Excel descargado. Búscalo en la carpeta Descargas.');
}

// --- Voz --------------------------------------------------------------------------
function bloqueVoz(valor, etiqueta) {
  const texto = h('textarea', { rows: 4, value: valor });
  let oido = null;
  const mic = boton('Hablar', () => {
    if (oido) { mic.textContent = 'Terminando…'; oido.parar(); return; }
    try {
      oido = escuchar({
        inicial: texto.value,
        alTexto: (t) => { texto.value = t; },
        alTerminar: (t, error) => {
          texto.value = t;
          oido = null;
          mic.textContent = 'Seguir hablando';
          mic.classList.remove('oyendo');
          if (error) avisar(error);
          fin?.();
        },
      });
      mic.textContent = 'Escuchando… toca para terminar';
      mic.classList.add('oyendo');
    } catch { oido = null; avisar('No se ha podido abrir el micrófono.'); }
  }, 'p');
  let fin = null;
  alSalir.push(() => oido?.parar());
  return {
    nodos: [hayVoz ? mic : h('p', { className: 'nota' }, 'Toca el recuadro y usa el micrófono del teclado para dictar.'), h('label', {}, etiqueta, texto)],
    /** Espera a que el dictado termine para no perder la última frase. */
    leer: () => (oido ? new Promise((ok) => {
      fin = () => { fin = null; ok(texto.value.trim()); };
      oido.parar();
    }) : Promise.resolve(texto.value.trim())),
  };
}

// --- Ticket nuevo --------------------------------------------------------------------
/** Con compra, la foto es del ticket de devolución de esa compra. */
function verNuevo(foto, vozPrevia = '', compra = null) {
  pantalla('');
  prepararLector(); // se va cargando mientras se habla
  const img = h('img', { className: 'foto', alt: 'Foto del ticket' });
  ponerFoto(img, foto);
  const voz = bloqueVoz(vozPrevia, 'Lo que has dicho (puedes corregirlo)');
  vista.append(
    h('h2', {}, compra ? 'Cuéntame la devolución' : 'Cuéntame este ticket'), img,
    h('p', {}, compra ? `Di qué has devuelto de la compra del ${fechaES(compra.fecha_compra)} en ${compra.comercio}. Por ejemplo: «He devuelto la bufanda».`
      : 'Por ejemplo: «Es una lavadora del MediaMarkt, pagada con la Visa de débito, con tres años de garantía». Si es una devolución: «He devuelto la bufanda de Zara».'),
    ...voz.nodos,
    boton('Continuar', async (e) => {
      const b = e.currentTarget;
      const mio = turno;
      await ocupar(b, 'Preparando la lectura…', async () => {
        const dicho = await voz.leer();
        const { sinLeer, ...r } = await analizar(foto, dicho, hoyLocal(), (p) => { b.textContent = `Leyendo el ticket… ${Math.round(p * 100)} %`; }, Boolean(compra));
        if (mio !== turno) return;
        verFicha({ ...r, transcripcion: dicho, ...(compra && { compra_id: compra.id }) }, foto);
        if (sinLeer) avisar('No he podido leer la foto. Completa los datos a mano o hablando.');
      });
    }, 'p'),
    boton('Cancelar', () => (compra ? verFicha(compra) : verLista())));
}

// --- Ficha: revisar uno nuevo o cambiar uno guardado --------------------------------------
const opciones = (o, vacio) => [vacio && h('option', { value: '' }, vacio), ...Object.entries(o).map(([v, x]) => h('option', { value: v }, x))].filter(Boolean);
const aNumero = (x) => (x.trim() === '' ? null : Number(x.trim().replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.')));

function fotoDe(t, fotoNueva) {
  const img = h('img', { className: 'foto', alt: 'Foto del ticket' });
  if (fotoNueva) ponerFoto(img, fotoNueva);
  else {
    const mio = turno;
    datos.foto(t).then((b) => { if (mio === turno) ponerFoto(img, b); }).catch(() => { img.alt = 'No se ha podido cargar la foto'; });
  }
  return img;
}
const quienSubio = (t) => h('p', { className: 'quien' }, t.subido_por ? `Subido por ${t.subido_por}` : 'No consta quién lo subió');
/** Al guardar el primer ticket en el modo de prueba se pregunta el nombre. En una familia ya se dio al entrar. */
function preguntarNombre(fotoNueva) {
  if (enNube || !fotoNueva || datos.nombre()) return { nodo: null, listo: () => true };
  const campo = h('input', { maxLength: 40, placeholder: 'Mamá, Luis…', autocomplete: 'off' });
  return {
    nodo: h('label', {}, 'Tu nombre (constará en los tickets que subas)', campo),
    listo() {
      const n = campo.value.trim();
      if (n) datos.ponerNombre(n); else { avisar('Escribe tu nombre, para saber quién sube el ticket.'); campo.focus(); }
      return Boolean(n);
    },
  };
}
const botonBorrar = (t) => boton('Borrar ticket', (e) => {
  const queda = t.devoluciones?.length ? ' Sus tickets de devolución se conservan, pero sin relacionar.' : '';
  if (confirm(`¿Borrar «${t.producto}» y su foto? No se puede deshacer.${queda}`)) {
    ocupar(e.currentTarget, 'Borrando…', async () => { await datos.borrar(t); avisar('Ticket borrado.'); verLista(); });
  }
}, 'r');

function verFicha(t, fotoNueva = null) {
  if (esDevolucion(t)) { verDevolucion(t, fotoNueva); return; }
  pantalla('');
  const img = fotoDe(t, fotoNueva);
  const nombre = preguntarNombre(fotoNueva);
  const c = {
    producto: h('input', { value: t.producto || '', maxLength: 200 }),
    articulos: h('textarea', { rows: 2, value: (t.articulos || []).join(', '), placeholder: 'Separados por comas' }),
    comercio: h('input', { value: t.comercio || '', maxLength: 200 }),
    fecha_compra: h('input', { type: 'date', value: t.fecha_compra || '', max: hoyLocal() }),
    importe: h('input', { inputMode: 'decimal', value: t.importe != null ? String(t.importe).replace('.', ',') : '' }),
    forma_pago: h('select', {}, opciones(PAGOS, 'Sin indicar')),
    tipo_tarjeta: h('input', { value: t.tipo_tarjeta || '', maxLength: 60, placeholder: 'Visa débito…' }),
    categoria: h('select', {}, opciones(CATEGORIAS)),
    garantia: h('input', { type: 'number', min: 0, max: 600, step: 1, value: t.garantia_indicada_meses ?? '', placeholder: 'Según la ley' }),
  };
  c.forma_pago.value = t.forma_pago || '';
  c.categoria.value = t.categoria || 'bien_nuevo';
  const tarjeta = h('label', {}, 'Tipo de tarjeta', c.tipo_tarjeta);
  const resumen = h('p', { className: 'nota' });
  const faltan = h('p', { className: 'nota' });

  const leer = () => {
    const base = {
      producto: c.producto.value.trim(), articulos: c.articulos.value.split(/,(?!\d)|\n/).map((x) => x.trim()).filter(Boolean), comercio: c.comercio.value.trim(), fecha_compra: c.fecha_compra.value || null,
      importe: aNumero(c.importe.value),
      forma_pago: c.forma_pago.value || null,
      tipo_tarjeta: c.forma_pago.value === 'tarjeta' ? c.tipo_tarjeta.value.trim() || null : null,
      categoria: c.categoria.value,
      garantia_indicada_meses: c.garantia.value === '' ? null : Number(c.garantia.value),
    };
    return { base, g: resolverGarantia(base) };
  };
  const refrescar = () => {
    const { base, g } = leer();
    tarjeta.hidden = base.forma_pago !== 'tarjeta';
    resumen.textContent = (g.tiene_garantia
      ? `Garantía de ${textoMeses(g.garantia_meses)}${g.garantia_hasta ? `, hasta el ${fechaES(g.garantia_hasta)}` : ''} (${g.garantia_origen === 'legal' ? 'la que marca la ley' : 'la que has indicado'}).`
      : 'Sin garantía.') + (g.aviso ? ` ${g.aviso}` : '');
    const f = camposQueFaltan(base);
    faltan.hidden = !f.length;
    faltan.textContent = `Falta saber: ${f.join(', ')}.`;
  };
  const form = h('form', { noValidate: true, oninput: refrescar, onsubmit: async (e) => {
    e.preventDefault();
    const { base, g } = leer();
    if (!base.producto || !base.comercio || !base.fecha_compra) { avisar('Hacen falta el producto, el lugar y la fecha.'); return; }
    if (base.fecha_compra > hoyLocal()) { avisar('La fecha de compra no puede ser futura.'); return; }
    if (base.importe !== null && !(base.importe >= 0 && base.importe < 1e8)) { avisar('Revisa el importe.'); return; }
    if (base.garantia_indicada_meses !== null && !(Number.isInteger(base.garantia_indicada_meses) && base.garantia_indicada_meses >= 0 && base.garantia_indicada_meses <= 600)) { avisar('Revisa los meses de garantía.'); return; }
    if (!nombre.listo()) return;
    const { aviso: _aviso, ...garantia } = g;
    await ocupar(guardar, 'Guardando…', async () => {
      await datos.guardar({ id: t.id || crypto.randomUUID(), tipo: 'compra', compra_id: null, devuelto_todo: false, ...base, ...garantia, transcripcion: t.transcripcion || null }, fotoNueva);
      avisar('Ticket guardado.');
      verLista();
    });
  } },
  h('label', {}, 'Qué es', c.producto), h('label', {}, 'Artículos del ticket (sirven para buscarlo)', c.articulos), h('label', {}, 'Dónde se compró', c.comercio),
  h('div', { className: 'dos' }, h('label', {}, 'Fecha de compra', c.fecha_compra), h('label', {}, 'Importe (€)', c.importe)),
  h('label', {}, 'Forma de pago', c.forma_pago), tarjeta,
  h('div', { className: 'dos' }, h('label', {}, 'Tipo de producto', c.categoria), h('label', {}, 'Meses de garantía', c.garantia)),
  resumen);
  const guardar = h('button', { className: 'b p' }, fotoNueva ? 'Guardar ticket' : 'Guardar cambios');
  form.append(...[nombre.nodo, guardar].filter(Boolean));
  vista.append(...[h('h2', {}, fotoNueva ? 'Comprueba los datos' : 'Ticket'), img, faltan,
    fotoNueva && h('p', { className: 'suave' }, 'La lectura automática puede fallar: compara la fecha y el importe con la foto.'),
    !fotoNueva && quienSubio(t),
    !fotoNueva && zonaDevoluciones(t),
    fotoNueva && boton('Completar hablando', () => verNuevo(fotoNueva, t.transcripcion)), form,
    !t.devoluciones?.length && boton('Es el ticket de una devolución', () => verDevolucion({ ...t, tipo: 'devolucion', sinRevisar: true }, fotoNueva)),
    !fotoNueva && botonBorrar(t),
    boton(fotoNueva ? 'Descartar' : 'Volver', verLista)].filter(Boolean));
  refrescar();
}

// --- Devoluciones ---------------------------------------------------------------------------
/** En la ficha de una compra: qué se devolvió, cuándo y cuánto se recuperó. */
function zonaDevoluciones(t) {
  const l = t.devoluciones || [];
  return h('section', {},
    l.length > 0 && h('h3', {}, devueltaDelTodo(t) ? 'Compra devuelta' : 'Devuelto en parte'),
    l.length > 0 && h('ul', { className: 'lista' }, l.map((d) => h('li', {}, h('button', { type: 'button', onclick: () => verFicha(d) },
      h('strong', {}, d.producto), h('span', { className: 'num' }, euros(d.importe)),
      h('span', { className: 'suave' }, `Devuelto el ${fechaES(d.fecha_compra)}${d.subido_por ? `, ${d.subido_por}` : ''}`), h('span', { className: 'suave num' }, 'Ver ticket'))))),
    l.length > 0 && h('p', { className: 'suave' }, `Reembolsado ${euros(reembolsado(t))}${t.importe != null ? ` de ${euros(t.importe)}` : ''}.`),
    !devueltaDelTodo(t) && elegirFoto('foto-devolucion', 'Añadir ticket de devolución', (foto) => verNuevo(foto, '', t)));
}

async function verDevolucion(t, fotoNueva = null) {
  pantalla('', h('p', { className: 'suave' }, 'Cargando…'));
  const mio = turno;
  let tickets;
  try { tickets = relacionar(await datos.listar()); } catch (e) {
    if (mio === turno) vista.replaceChildren(h('p', {}, mensajeError(e)), boton('Reintentar', () => verDevolucion(t, fotoNueva)));
    return;
  }
  if (mio !== turno) return;
  const nueva = Boolean(fotoNueva || t.sinRevisar); // aún hay que emparejar los artículos leídos con los de la compra
  const { compras, segura } = comprasPosibles(t, tickets);
  const fijada = tickets.find((x) => x.id === t.compra_id);
  if (fijada && !compras.includes(fijada)) compras.unshift(fijada);
  const elegida = fijada || (nueva && segura ? compras[0] : null);

  const c = {
    compra: h('select', { onchange: () => { pintarArticulos(true); if (laCompra()) c.comercio.value = laCompra().comercio; } }, h('option', { value: '' }, 'Sin relacionar con ninguna compra'),
      compras.map((x) => h('option', { value: x.id }, `${fechaES(x.fecha_compra)}, ${x.comercio}: ${x.producto}`))),
    otros: h('input', { maxLength: 400, placeholder: 'Separados por comas' }),
    fecha: h('input', { type: 'date', value: t.fecha_compra || '', max: hoyLocal() }),
    importe: h('input', { inputMode: 'decimal', value: t.importe != null ? String(t.importe).replace('.', ',') : '' }),
    comercio: h('input', { value: (nueva && elegida?.comercio) || t.comercio || '', maxLength: 200 }),
    forma: h('select', {}, opciones(REEMBOLSOS, 'Sin indicar')),
    tarjeta: h('input', { value: t.tipo_tarjeta || '', maxLength: 60, placeholder: 'Visa débito…' }),
    todo: h('input', { type: 'checkbox', checked: Boolean(t.devuelto_todo) }),
  };
  c.compra.value = elegida?.id || '';
  c.forma.value = t.forma_pago || '';
  const nombre = preguntarNombre(fotoNueva);
  let todoAMano = !nueva; // si no se ha tocado, se marca solo cuando lo reembolsado cubre toda la compra
  const zonaArticulos = h('fieldset', {});
  const cajaTarjeta = h('label', {}, 'Tarjeta donde se devuelve', c.tarjeta);
  const cajaTodo = h('label', { className: 'casilla' }, c.todo, 'Con esto queda devuelta toda la compra');
  const resumen = h('p', { className: 'nota' });
  const laCompra = () => compras.find((x) => x.id === c.compra.value) || null;

  const pintarArticulos = (cambiada = false) => {
    const compra = laCompra();
    const lista = compra ? articulosDe(compra) : [];
    const leidos = t.articulos || [];
    let marcados;
    let sueltos = [];
    if (!nueva && !cambiada) {
      marcados = lista.filter((a) => leidos.includes(a));
      sueltos = leidos.filter((a) => !lista.includes(a));
    } else {
      const nombre = t.dicho ?? t.producto;
      marcados = lista.filter((a) => leidos.some((x) => mismoArticulo(a, x)));
      if (!marcados.length && nombre) marcados = lista.filter((a) => mismoArticulo(a, nombre));
      if (!marcados.length && nombre) marcados = lista.filter((a) => articuloPariente(a, nombre));
      if (!marcados.length && lista.length === 1) marcados = lista;
      if (!marcados.length) sueltos = nombre ? [nombre] : leidos;
    }
    c.otros.value = sueltos.join(', ');
    zonaArticulos.replaceChildren(h('legend', {}, 'Qué se ha devuelto'),
      ...lista.map((a) => h('label', { className: 'casilla' }, h('input', { type: 'checkbox', value: a, name: 'articulo', checked: marcados.includes(a) }), a)),
      h('label', {}, lista.length ? 'Otro artículo' : 'Artículos devueltos', c.otros));
  };
  const leer = () => ({
    articulos: [...[...zonaArticulos.querySelectorAll('[name=articulo]:checked')].map((x) => x.value), ...c.otros.value.split(/,(?!\d)/).map((x) => x.trim()).filter(Boolean)],
    fecha_compra: c.fecha.value || null, importe: aNumero(c.importe.value), comercio: c.comercio.value.trim(),
    forma_pago: c.forma.value || null, tipo_tarjeta: c.forma.value === 'tarjeta' ? c.tarjeta.value.trim() || null : null,
  });
  const refrescar = () => {
    const d = leer();
    const compra = laCompra();
    const otras = compra ? compra.devoluciones.filter((x) => x.id !== t.id) : [];
    const total = Math.round((reembolsado({ devoluciones: otras }) + (d.importe || 0)) * 100) / 100;
    if (!todoAMano) c.todo.checked = Boolean(compra && Number(compra.importe) > 0 && total >= Number(compra.importe));
    cajaTodo.hidden = !compra;
    cajaTarjeta.hidden = d.forma_pago !== 'tarjeta';
    resumen.textContent = !compra ? 'Elige la compra a la que pertenece. Si aún no la has guardado, guarda esto así y relaciónalo más tarde.'
      : [`Compra del ${fechaES(compra.fecha_compra)} en ${compra.comercio}${compra.importe != null ? `, ${euros(compra.importe)}` : ''}.`,
        ...otras.map((x) => `Ya se devolvió ${x.producto} el ${fechaES(x.fecha_compra)}.`),
        compra.importe != null && total > Number(compra.importe) && `Ojo: lo reembolsado (${euros(total)}) supera lo que costó.`].filter(Boolean).join(' ');
  };
  pintarArticulos();
  c.todo.addEventListener('change', () => { todoAMano = true; });

  const guardar = h('button', { className: 'b p' }, fotoNueva ? 'Guardar devolución' : 'Guardar cambios');
  const form = h('form', { noValidate: true, oninput: refrescar, onchange: refrescar, onsubmit: async (e) => {
    e.preventDefault();
    const d = leer();
    const compra = laCompra();
    if (!d.articulos.length) { avisar('Indica qué se ha devuelto.'); return; }
    if (!d.fecha_compra || !d.comercio) { avisar('Hacen falta la fecha de la devolución y la tienda.'); return; }
    if (d.fecha_compra > hoyLocal()) { avisar('La fecha de la devolución no puede ser futura.'); return; }
    if (compra && d.fecha_compra < compra.fecha_compra) { avisar('La devolución no puede ser anterior a la compra. Revisa la fecha.'); return; }
    if (d.importe === null || !(d.importe >= 0 && d.importe < 1e8)) { avisar('Revisa el importe reembolsado.'); return; }
    if (!nombre.listo()) return;
    await ocupar(guardar, 'Guardando…', async () => {
      await datos.guardar({
        id: t.id || crypto.randomUUID(), tipo: 'devolucion', compra_id: compra?.id || null, devuelto_todo: Boolean(compra && c.todo.checked),
        producto: d.articulos.join(', '), ...d, categoria: 'sin_garantia', garantia_indicada_meses: null,
        tiene_garantia: false, garantia_meses: 0, garantia_origen: 'ninguna', garantia_hasta: null, transcripcion: t.transcripcion || null,
      }, fotoNueva);
      avisar(compra ? 'Devolución guardada y unida a su compra.' : 'Devolución guardada, sin relacionar.');
      verLista();
    });
  } },
  h('label', {}, 'Compra a la que pertenece', c.compra), resumen, zonaArticulos,
  h('div', { className: 'dos' }, h('label', {}, 'Fecha de devolución', c.fecha), h('label', {}, 'Reembolso (€)', c.importe)),
  cajaTodo, h('label', {}, 'Tienda', c.comercio), h('label', {}, 'Cómo te lo han devuelto', c.forma), cajaTarjeta, nombre.nodo || '', guardar);

  vista.replaceChildren(...[h('h2', {}, fotoNueva ? 'Comprueba la devolución' : 'Devolución'), fotoDe(t, fotoNueva),
    !fotoNueva && quienSubio(t),
    nueva && h('p', { className: 'suave' }, `${elegida && !fijada ? 'He buscado la compra a la que pertenece: comprueba que es esa. ' : ''}Compara la fecha y el importe con la foto.`),
    !nueva && fijada && boton('Ver el ticket de compra', () => verFicha(fijada)),
    fotoNueva && boton('Completar hablando', () => verNuevo(fotoNueva, t.transcripcion, fijada)), form,
    !fijada && boton('No es una devolución, es una compra', () => verFicha({ ...t, tipo: 'compra', categoria: null }, fotoNueva)),
    !fotoNueva && !t.sinRevisar && botonBorrar(t),
    boton(fotoNueva ? 'Descartar' : 'Volver', verLista)].filter(Boolean));
  refrescar();
}

// --- Acceso y familia ----------------------------------------------------------------------
const conGuiones = (c) => c.replace(/(.{4})(?=.)/g, '$1-');

function verAcceso() {
  pantalla('');
  // Un enlace de invitación lleva el código detrás de #, que el navegador no envía al servidor.
  const invitado = new URLSearchParams(location.hash.slice(1)).get('codigo') || '';
  const campo = (props) => h('input', { required: true, autocomplete: 'off', ...props });
  const codigo = campo({ value: invitado, maxLength: 30, autocapitalize: 'characters', spellcheck: false, placeholder: 'XXXX-XXXX-XXXX-XXXX' });
  const quien = campo({ maxLength: 40, placeholder: 'Mamá, Luis…' });
  const nombre = campo({ maxLength: 60, placeholder: 'Familia García' });
  const quienCrea = campo({ maxLength: 40, placeholder: 'Mamá, Luis…' });
  const entrar = h('button', { className: 'b p' }, 'Entrar');
  const crear = h('button', { className: 'b' }, 'Crear familia');
  const enviar = (b, texto, f) => (e) => {
    e.preventDefault();
    ocupar(b, texto, async () => { await f(); history.replaceState(null, '', location.pathname); await arrancar(); });
  };
  vista.append(h('h2', {}, 'Entra en tu familia'),
    h('form', { onsubmit: enviar(entrar, 'Entrando…', () => datos.entrar(codigo.value, quien.value)) },
      h('label', {}, 'Código de la familia', codigo), h('label', {}, 'Tu nombre', quien), entrar),
    h('h2', {}, 'O crea una nueva'), h('p', {}, 'Te daremos un código para que entren los demás.'),
    h('form', { onsubmit: enviar(crear, 'Creando…', async () => { await datos.crearFamilia(nombre.value, quienCrea.value); recienCreada = true; }) },
      h('label', {}, 'Nombre de la familia', nombre), h('label', {}, 'Tu nombre', quienCrea), crear));
}

async function verFamilia() {
  pantalla('familia', h('p', { className: 'suave' }, 'Cargando…'));
  if (!enNube) {
    const quien = h('input', { value: datos.nombre(), required: true, maxLength: 40, placeholder: 'Mamá, Luis…', autocomplete: 'off' });
    vista.replaceChildren(h('h2', {}, 'Familia'),
      h('form', { onsubmit: (e) => {
        e.preventDefault();
        if (!quien.value.trim()) return;
        datos.ponerNombre(quien.value.trim());
        avisar('Nombre guardado. Constará en los tickets que subas desde ahora.');
      } }, h('label', {}, 'Tu nombre en este dispositivo', quien), h('button', { className: 'b' }, 'Guardar nombre')),
      h('p', {}, 'En el modo de prueba no hay grupos familiares. Al conectar la app con su servidor, cada familia entrará con su código y verá solo sus tickets.'));
    return;
  }
  const mio = turno;
  let ms;
  try { [familia, ms] = await Promise.all([datos.familia(), datos.miembros()]); } catch (e) {
    if (mio === turno) vista.replaceChildren(h('p', {}, mensajeError(e)), boton('Reintentar', verFamilia));
    return;
  }
  if (mio !== turno) return;
  if (!familia) { await arrancar(); return; }
  const yo = sesion.user.id;
  const admin = ms.some((m) => m.user_id === yo && m.rol === 'admin');
  const codigo = conGuiones(familia.codigo);
  const compartir = async () => {
    const text = `Entra en «${familia.nombre}» en Almacén de tickets.\nCódigo: ${codigo}\n${location.origin}${location.pathname}#codigo=${codigo}`;
    try {
      if (navigator.share) await navigator.share({ text });
      else { await navigator.clipboard.writeText(text); avisar('Invitación copiada. Pégala en un mensaje.'); }
    } catch (e) { if (e.name !== 'AbortError') avisar('No se ha podido compartir. Copia el código a mano.'); }
  };
  vista.replaceChildren(...[h('h2', {}, familia.nombre),
    h('p', {}, 'Código de la familia'), h('p', { className: 'codigo' }, codigo),
    h('p', { className: 'nota' }, 'Guárdalo en un lugar seguro: hace falta para entrar desde otro móvil o si borras la app. Quien lo tenga puede ver y cambiar vuestros tickets.'),
    boton('Enviar a alguien de la familia', compartir, 'p'),
    h('h3', {}, 'Dispositivos con acceso'),
    ...ms.map((m) => h('div', { className: 'fila' }, h('span', {}, m.nombre, m.user_id === yo ? ' (este dispositivo)' : '', m.rol === 'admin' ? ', administra' : ''),
      admin && m.user_id !== yo && h('button', { type: 'button', onclick: (e) => {
        if (confirm(`¿Quitar a ${m.nombre}? Dejará de ver los tickets y el código de la familia cambiará.`)) ocupar(e.currentTarget, '…', async () => { await datos.quitar(m.user_id); await verFamilia(); });
      } }, 'Quitar'))),
    h('div', { className: 'hueco' }),
    admin && boton('Cambiar el código', (e) => {
      if (confirm('¿Cambiar el código? El anterior dejará de servir para entrar. Los que ya están dentro no notan nada.')) ocupar(e.currentTarget, 'Cambiando…', async () => { await datos.cambiarCodigo(); await verFamilia(); });
    }),
    boton('Salir en este dispositivo', (e) => {
      if (confirm('¿Salir? Para volver a ver los tickets necesitarás el código. ¿Lo tienes guardado?')) ocupar(e.currentTarget, 'Saliendo…', async () => { await datos.salir(); await arrancar(); });
    }, 'r')].filter(Boolean));
}

// --- Inicio ----------------------------------------------------------------------------------
async function arrancar() {
  if (enNube) {
    sesion = await datos.sesion();
    familia = sesion ? await datos.familia() : null;
    if (!familia) { verAcceso(); return; }
    if (recienCreada) { recienCreada = false; await verFamilia(); return; }
  }
  await verLista();
}

nav.addEventListener('click', (e) => {
  const ir = e.target.dataset.ir;
  if (ir === 'lista') verLista();
  if (ir === 'familia') verFamilia();
});

const iniciar = () => arrancar().catch((e) => { console.error(e); pantalla('', h('p', {}, mensajeError(e)), boton('Reintentar', iniciar)); });
iniciar();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(console.error);
