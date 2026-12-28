import { datos, enNube, mensajeError } from './datos.js';
import { CATEGORIAS, PAGOS, camposQueFaltan, estadoGarantia, fechaES, hoyLocal, resolverGarantia, textoMeses } from './logica.js';
import { escuchar, hayVoz } from './voz.js';
import { crearExcel } from './excel.js';

const vista = document.getElementById('vista');
const nav = document.getElementById('nav');
let sesion = null;
let familia = null;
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
  const k = Math.min(1, 2000 / Math.max(bmp.width, bmp.height));
  const c = h('canvas', { width: Math.round(bmp.width * k), height: Math.round(bmp.height * k) });
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close();
  return new Promise((ok, mal) => c.toBlob((b) => (b ? ok(b) : mal(new Error('No se puede preparar la foto.'))), 'image/jpeg', 0.82));
}

// --- Lista ----------------------------------------------------------------------
async function verLista() {
  pantalla('lista', h('p', { className: 'suave' }, 'Cargando tickets…'));
  const mio = turno;
  let tickets;
  try { tickets = await datos.listar(); } catch (e) {
    if (mio === turno) vista.replaceChildren(h('p', {}, mensajeError(e)), boton('Reintentar', verLista));
    return;
  }
  if (mio !== turno) return;

  const hoy = hoyLocal();
  const lista = h('ul', { className: 'lista' });
  const vacio = h('p', { className: 'suave' });
  const normal = (s) => s.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
  const pintar = () => {
    const q = normal(buscar.value.trim());
    const ver = tickets.filter((t) => {
      const e = estadoGarantia(t, hoy).clase;
      return (filtro.value === 'todos' || e === 'ok' || e === 'pronto') &&
        normal([t.producto, t.comercio, t.tipo_tarjeta || '', fechaES(t.fecha_compra)].join(' ')).includes(q);
    });
    lista.replaceChildren(...ver.map((t) => {
      const e = estadoGarantia(t, hoy);
      return h('li', {}, h('button', { type: 'button', onclick: () => verFicha(t) },
        h('strong', {}, t.producto),
        h('span', { className: 'num' }, t.importe != null ? `${Number(t.importe).toFixed(2).replace('.', ',')} €` : ''),
        h('span', { className: 'suave' }, `${t.comercio}, ${fechaES(t.fecha_compra)}`),
        h('span', { className: `suave num ${e.clase}` }, e.texto)));
    }));
    vacio.textContent = tickets.length ? (ver.length ? '' : 'Ningún ticket coincide con la búsqueda.')
      : 'Todavía no hay tickets. Haz una foto al primero y cuenta de qué es.';
  };
  const buscar = h('input', { type: 'search', placeholder: 'Producto, tienda, tarjeta…', oninput: pintar });
  const filtro = h('select', { onchange: pintar }, h('option', { value: 'todos' }, 'Todos'), h('option', { value: 'garantia' }, 'En garantía'));
  vista.replaceChildren(
    ...[!enNube && h('p', { className: 'nota' }, 'Modo de prueba: los tickets se guardan solo en este dispositivo y la fecha no se lee sola.'),
      tickets.length > 0 && h('div', { className: 'dos' }, h('label', {}, 'Buscar', buscar), h('label', {}, 'Mostrar', filtro)),
      lista, vacio,
      tickets.length > 0 && boton('Descargar Excel', (e) => ocupar(e.currentTarget, 'Preparando Excel…', () => descargar(tickets))),
      h('div', { className: 'fijo' }, elegirFoto())].filter(Boolean));
  pintar();
}

function elegirFoto() {
  const input = h('input', { type: 'file', accept: 'image/*', id: 'foto', onchange: async () => {
    const f = input.files[0];
    input.value = '';
    if (!f) return;
    try { verNuevo(await reducirFoto(f)); } catch (e) { avisar(mensajeError(e)); }
  } });
  return [input, h('label', { htmlFor: 'foto', className: 'b p' }, 'Añadir foto de un ticket')];
}

async function descargar(tickets) {
  const { datos: bytes, sinFoto } = await crearExcel(tickets, async (t) => {
    const blob = await datos.foto(t);
    const b = await createImageBitmap(blob);
    const r = { datos: await blob.arrayBuffer(), ancho: b.width, alto: b.height };
    b.close();
    return r;
  });
  const f = new File([bytes], `tickets-${hoyLocal()}.xlsx`, { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  if (sinFoto) avisar(`${sinFoto} ${sinFoto === 1 ? 'foto no se ha podido' : 'fotos no se han podido'} incluir.`);
  // En iPhone, una app instalada no descarga bien: se usa el menú de compartir.
  if (/iPhone|iPad/.test(navigator.userAgent) && navigator.canShare?.({ files: [f] })) {
    try { await navigator.share({ files: [f] }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  const url = URL.createObjectURL(f);
  h('a', { href: url, download: f.name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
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
function verNuevo(foto, vozPrevia = '') {
  pantalla('');
  const img = h('img', { className: 'foto', alt: 'Foto del ticket' });
  ponerFoto(img, foto);
  const voz = bloqueVoz(vozPrevia, 'Lo que has dicho (puedes corregirlo)');
  vista.append(
    h('h2', {}, 'Cuéntame este ticket'), img,
    h('p', {}, 'Por ejemplo: «Es una lavadora del MediaMarkt, pagada con la Visa de débito, con tres años de garantía».'),
    ...voz.nodos,
    boton('Continuar', async (e) => {
      const b = e.currentTarget;
      const mio = turno;
      await ocupar(b, 'Leyendo el ticket…', async () => {
        const dicho = await voz.leer();
        if (!dicho && !enNube) { avisar('Di o escribe primero de qué es el ticket.'); return; }
        const r = await datos.analizar(foto, dicho, hoyLocal());
        if (mio === turno) verFicha({ ...r, transcripcion: dicho }, foto);
      });
    }, 'p'),
    boton('Cancelar', verLista));
}

// --- Ficha: revisar uno nuevo o cambiar uno guardado --------------------------------------
function verFicha(t, fotoNueva = null) {
  pantalla('');
  const img = h('img', { className: 'foto', alt: 'Foto del ticket' });
  if (fotoNueva) ponerFoto(img, fotoNueva);
  else {
    const mio = turno;
    datos.foto(t).then((b) => { if (mio === turno) ponerFoto(img, b); }).catch(() => { img.alt = 'No se ha podido cargar la foto'; });
  }

  const opciones = (o, vacio) => [vacio && h('option', { value: '' }, vacio), ...Object.entries(o).map(([v, x]) => h('option', { value: v }, x))].filter(Boolean);
  const c = {
    producto: h('input', { value: t.producto || '', maxLength: 200 }),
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
      producto: c.producto.value.trim(), comercio: c.comercio.value.trim(), fecha_compra: c.fecha_compra.value || null,
      importe: c.importe.value.trim() === '' ? null : Number(c.importe.value.trim().replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.')),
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
    const { aviso: _aviso, ...garantia } = g;
    await ocupar(guardar, 'Guardando…', async () => {
      await datos.guardar({ id: t.id || crypto.randomUUID(), ...base, ...garantia, transcripcion: t.transcripcion || null }, fotoNueva);
      avisar('Ticket guardado.');
      verLista();
    });
  } },
  h('label', {}, 'Qué es', c.producto), h('label', {}, 'Dónde se compró', c.comercio),
  h('div', { className: 'dos' }, h('label', {}, 'Fecha de compra', c.fecha_compra), h('label', {}, 'Importe (€)', c.importe)),
  h('label', {}, 'Forma de pago', c.forma_pago), tarjeta,
  h('div', { className: 'dos' }, h('label', {}, 'Tipo de producto', c.categoria), h('label', {}, 'Meses de garantía', c.garantia)),
  resumen);
  const guardar = h('button', { className: 'b p' }, fotoNueva ? 'Guardar ticket' : 'Guardar cambios');
  form.append(guardar);
  vista.append(...[h('h2', {}, fotoNueva ? 'Comprueba los datos' : 'Ticket'), img, faltan,
    fotoNueva && boton('Completar hablando', () => verNuevo(fotoNueva, t.transcripcion)), form,
    !fotoNueva && boton('Borrar ticket', (e) => {
      if (confirm(`¿Borrar «${t.producto}» y su foto? No se puede deshacer.`)) {
        ocupar(e.currentTarget, 'Borrando…', async () => { await datos.borrar(t); avisar('Ticket borrado.'); verLista(); });
      }
    }, 'r'),
    boton(fotoNueva ? 'Descartar' : 'Volver', verLista)].filter(Boolean));
  refrescar();
}

// --- Acceso y familia ----------------------------------------------------------------------
function verAcceso() {
  pantalla('');
  const correo = h('input', { type: 'email', autocomplete: 'email', required: true });
  const enviar = h('button', { className: 'b p' }, 'Enviarme un código');
  vista.append(h('h2', {}, 'Entrar'), h('p', {}, 'Escribe tu correo y te enviaremos un código. No hace falta contraseña.'),
    h('form', { onsubmit: (e) => {
      e.preventDefault();
      const c = correo.value.trim().toLowerCase();
      ocupar(enviar, 'Enviando…', async () => { await datos.pedirCodigo(c); verCodigo(c); });
    } }, h('label', {}, 'Correo electrónico', correo), enviar));
}

function verCodigo(correo) {
  pantalla('');
  const codigo = h('input', { inputMode: 'numeric', autocomplete: 'one-time-code', required: true, maxLength: 10 });
  const entrar = h('button', { className: 'b p' }, 'Entrar');
  vista.append(h('h2', {}, 'Escribe el código'), h('p', {}, `Lo hemos enviado a ${correo}. Mira también en correo no deseado.`),
    h('form', { onsubmit: (e) => {
      e.preventDefault();
      ocupar(entrar, 'Entrando…', async () => { await datos.entrar(correo, codigo.value.replace(/\s/g, '')); await arrancar(); });
    } }, h('label', {}, 'Código', codigo), entrar), boton('Usar otro correo', verAcceso));
}

async function verSinFamilia() {
  const inv = await datos.misInvitaciones();
  pantalla('');
  const nombre = h('input', { required: true, maxLength: 60, placeholder: 'Familia García' });
  const crear = h('button', { className: 'b p' }, 'Crear familia');
  vista.append(h('h2', {}, 'Tu familia'),
    ...inv.map((i) => boton(`Unirme a «${i.familia}»`, (e) => ocupar(e.currentTarget, 'Uniéndote…', async () => { await datos.aceptar(i.id); await arrancar(); }), 'p')),
    h('p', {}, inv.length ? 'O crea una familia nueva:' : `Si alguien de tu familia ya usa la app, pídele que invite a ${sesion.user.email}. Si no, crea la familia tú.`),
    h('form', { onsubmit: (e) => { e.preventDefault(); ocupar(crear, 'Creando…', async () => { await datos.crearFamilia(nombre.value); await arrancar(); }); } },
      h('label', {}, 'Nombre de la familia', nombre), crear),
    boton('Volver a comprobar', (e) => ocupar(e.currentTarget, 'Comprobando…', verSinFamilia)),
    boton('Cerrar sesión', async () => { await datos.cerrar(); await arrancar(); }));
}

async function verFamilia() {
  pantalla('familia', h('p', { className: 'suave' }, 'Cargando…'));
  if (!enNube) {
    vista.replaceChildren(h('h2', {}, 'Familia'), h('p', {}, 'En el modo de prueba no hay grupos familiares. Al conectar la app con su servidor, cada persona entrará con su correo y todos veréis los mismos tickets.'));
    return;
  }
  const mio = turno;
  let ms, inv;
  try { [ms, inv] = await Promise.all([datos.miembros(), datos.invitados()]); } catch (e) {
    if (mio === turno) vista.replaceChildren(h('p', {}, mensajeError(e)), boton('Reintentar', verFamilia));
    return;
  }
  if (mio !== turno) return;
  const yo = sesion.user.id;
  const admin = ms.some((m) => m.user_id === yo && m.rol === 'admin');
  const correo = h('input', { type: 'email', required: true });
  const invitar = h('button', { className: 'b p' }, 'Invitar');
  const quitar = (texto, pregunta, f) => h('button', { type: 'button', onclick: (e) => {
    if (confirm(pregunta)) ocupar(e.currentTarget, '…', async () => { await f(); verFamilia(); });
  } }, texto);
  vista.replaceChildren(...[h('h2', {}, familia.nombre),
    ...ms.map((m) => h('div', { className: 'fila' }, h('span', {}, m.correo, m.rol === 'admin' ? ' (administra)' : ''),
      admin && m.user_id !== yo && quitar('Quitar', `¿Quitar a ${m.correo}? Dejará de ver los tickets.`, () => datos.quitar(m.user_id)))),
    inv.length > 0 && h('h3', {}, 'Invitaciones pendientes'),
    ...inv.map((i) => h('div', { className: 'fila' }, h('span', {}, i.correo), admin && quitar('Anular', `¿Anular la invitación de ${i.correo}?`, () => datos.anularInvitacion(i.id)))),
    admin && h('h3', {}, 'Invitar a alguien'),
    admin && h('form', { onsubmit: (e) => {
      e.preventDefault();
      ocupar(invitar, 'Invitando…', async () => { await datos.invitar(correo.value); avisar('Invitación creada. Dile que abra la app y entre con ese correo.'); verFamilia(); });
    } }, h('label', {}, 'Su correo electrónico', correo), invitar),
    h('h3', {}, 'Tu cuenta'), h('p', { className: 'suave' }, sesion.user.email),
    boton('Cerrar sesión', async () => { await datos.cerrar(); await arrancar(); }),
    boton('Salir de la familia', (e) => {
      if (confirm('¿Salir de la familia? Dejarás de ver sus tickets.')) ocupar(e.currentTarget, 'Saliendo…', async () => { await datos.salir(); await arrancar(); });
    }, 'r')].filter(Boolean));
}

// --- Inicio ----------------------------------------------------------------------------------
async function arrancar() {
  if (enNube) {
    sesion = await datos.sesion();
    if (!sesion) { familia = null; verAcceso(); return; }
    familia = await datos.familia();
    if (!familia) { await verSinFamilia(); return; }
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
