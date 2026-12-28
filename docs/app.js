import { datos, enNube, mensajeError } from './datos.js';
import { CATEGORIAS, PAGOS, camposQueFaltan, estadoGarantia, fechaES, hoyLocal, resolverGarantia, textoMeses } from './logica.js';
import { escuchar, hayVoz } from './voz.js';
import { analizar, prepararLector } from './lectura.js';
import { crearExcel } from './excel.js';
import { buscar, describir, interpretarBusqueda } from './busqueda.js';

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
  try { tickets = await datos.listar(); } catch (e) {
    if (mio === turno) vista.replaceChildren(h('p', {}, mensajeError(e)), boton('Reintentar', verLista));
    return;
  }
  if (mio !== turno) return;

  const hoy = hoyLocal();
  const zona = h('div');
  let criterios = null; // los de la última frase completa; null mientras se escribe
  const plano = (x) => x.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
  const fila = (t) => {
    const e = estadoGarantia(t, hoy);
    return h('li', {}, h('button', { type: 'button', onclick: () => verFicha(t) },
      h('strong', {}, t.producto),
      h('span', { className: 'num' }, t.importe != null ? `${Number(t.importe).toFixed(2).replace('.', ',')} €` : ''),
      h('span', { className: 'suave' }, `${t.comercio}, ${fechaES(t.fecha_compra)}`),
      h('span', { className: `suave num ${e.clase}` }, e.texto)));
  };
  const grupo = (titulo, l) => (l.length ? [titulo && h('h3', {}, titulo), h('ul', { className: 'lista' }, l.map(fila))] : []);
  const texto = (x) => h('p', { className: 'suave' }, x);
  const pintar = () => {
    const base = filtro.value === 'todos' ? tickets : tickets.filter((t) => ['ok', 'pronto'].includes(estadoGarantia(t, hoy).clase));
    const frase = entrada.value.trim();
    let nodos;
    if (!tickets.length) nodos = [texto('Todavía no hay tickets. Haz una foto al primero y cuenta de qué es.')];
    else if (!frase) nodos = base.length ? grupo('', base) : [texto('No hay tickets en garantía.')];
    else {
      const c = criterios || interpretarBusqueda(frase, hoy);
      const r = buscar(base, c, hoy);
      if (!criterios) { // mientras se escribe, también valen las palabras a medias
        const a = plano(frase);
        const medias = base.filter((t) => !r.encontrados.includes(t) && plano([t.producto, ...(t.articulos || []), t.comercio, t.tipo_tarjeta || '', fechaES(t.fecha_compra)].join(' ')).includes(a));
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
    criterios = frase ? interpretarBusqueda(frase, hoy) : null;
    pintar();
  };
  const entrada = h('input', { type: 'search', enterKeyHint: 'search', placeholder: 'Suéter comprado en Navidad', oninput: () => { criterios = null; pintar(); } });
  const filtro = h('select', { onchange: pintar }, h('option', { value: 'todos' }, 'Todos los tickets'), h('option', { value: 'garantia' }, 'Solo en garantía'));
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
function verNuevo(foto, vozPrevia = '') {
  pantalla('');
  prepararLector(); // se va cargando mientras se habla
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
      await ocupar(b, 'Preparando la lectura…', async () => {
        const dicho = await voz.leer();
        const { sinLeer, ...r } = await analizar(foto, dicho, hoyLocal(), (p) => { b.textContent = `Leyendo el ticket… ${Math.round(p * 100)} %`; });
        if (mio !== turno) return;
        verFicha({ ...r, transcripcion: dicho }, foto);
        if (sinLeer) avisar('No he podido leer la foto. Completa los datos a mano o hablando.');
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
  h('label', {}, 'Qué es', c.producto), h('label', {}, 'Artículos del ticket (sirven para buscarlo)', c.articulos), h('label', {}, 'Dónde se compró', c.comercio),
  h('div', { className: 'dos' }, h('label', {}, 'Fecha de compra', c.fecha_compra), h('label', {}, 'Importe (€)', c.importe)),
  h('label', {}, 'Forma de pago', c.forma_pago), tarjeta,
  h('div', { className: 'dos' }, h('label', {}, 'Tipo de producto', c.categoria), h('label', {}, 'Meses de garantía', c.garantia)),
  resumen);
  const guardar = h('button', { className: 'b p' }, fotoNueva ? 'Guardar ticket' : 'Guardar cambios');
  form.append(guardar);
  vista.append(...[h('h2', {}, fotoNueva ? 'Comprueba los datos' : 'Ticket'), img, faltan,
    fotoNueva && h('p', { className: 'suave' }, 'La lectura automática puede fallar: compara la fecha y el importe con la foto.'),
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
    vista.replaceChildren(h('h2', {}, 'Familia'), h('p', {}, 'En el modo de prueba no hay grupos familiares. Al conectar la app con su servidor, cada familia entrará con su código y verá solo sus tickets.'));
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
