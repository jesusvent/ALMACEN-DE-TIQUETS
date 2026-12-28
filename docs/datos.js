// Dos almacenes con las mismas funciones: el del dispositivo (modo de prueba) y el de la familia (Supabase).
import { SUPABASE_URL, SUPABASE_CLAVE_PUBLICA } from './config.js';
import { interpretarVoz } from './logica.js';

export const enNube = Boolean(SUPABASE_URL && SUPABASE_CLAVE_PUBLICA);

// --- En este dispositivo -----------------------------------------------------
function almacenLocal() {
  let db;
  const abrir = () => (db ??= new Promise((ok, mal) => {
    const p = indexedDB.open('almacen-tickets', 1);
    p.onupgradeneeded = () => p.result.createObjectStore('tickets', { keyPath: 'id' });
    p.onsuccess = () => ok(p.result);
    p.onerror = () => mal(p.error);
  }));
  const op = async (modo, f) => {
    const d = await abrir();
    return new Promise((ok, mal) => {
      const tx = d.transaction('tickets', modo);
      const r = f(tx.objectStore('tickets'));
      tx.oncomplete = () => ok(r.result);
      tx.onerror = tx.onabort = () => mal(new Error('No se ha podido guardar en este dispositivo.'));
    });
  };
  return {
    async listar() {
      const t = await op('readonly', (s) => s.getAll());
      return t.sort((a, b) => b.fecha_compra.localeCompare(a.fecha_compra));
    },
    async guardar(t, foto) {
      const previo = foto ? null : await op('readonly', (s) => s.get(t.id));
      await op('readwrite', (s) => s.put({ ...t, foto: foto ?? previo?.foto }));
    },
    borrar: (t) => op('readwrite', (s) => s.delete(t.id)),
    foto: async (t) => (await op('readonly', (s) => s.get(t.id))).foto,
    analizar: async (_foto, voz) => interpretarVoz(voz),
  };
}

// --- En la nube, compartido por la familia -----------------------------------
const TRADUCCION = [
  [/token has expired|invalid.*(otp|token)/i, 'El código no es correcto o ha caducado.'],
  [/rate limit|security purposes/i, 'Demasiados intentos. Espera un minuto y vuelve a probar.'],
  [/failed to fetch|network|load failed/i, 'No hay conexión a internet.'],
  [/duplicate key/i, 'Ese correo ya está invitado.'],
  [/row-level security/i, 'No tienes permiso para hacer eso.'],
];
export function mensajeError(e) {
  const m = e?.message || String(e);
  return TRADUCCION.find(([re]) => re.test(m))?.[1] || m;
}

function almacenNube() {
  const sb = globalThis.supabase.createClient(SUPABASE_URL, SUPABASE_CLAVE_PUBLICA);
  const ok = ({ data, error }) => { if (error) throw error; return data; };
  const fotos = () => sb.storage.from('tickets');
  let familiaId = null;
  return {
    sesion: async () => (await sb.auth.getSession()).data.session,
    pedirCodigo: async (email) => ok(await sb.auth.signInWithOtp({ email })),
    entrar: async (email, token) => ok(await sb.auth.verifyOtp({ email, token, type: 'email' })),
    async cerrar() { familiaId = null; await sb.auth.signOut({ scope: 'local' }); },
    async familia() {
      const f = ok(await sb.from('familias').select('id,nombre').maybeSingle());
      familiaId = f?.id ?? null;
      return f;
    },
    miembros: async () => ok(await sb.from('miembros').select('user_id,correo,rol').order('unido_en')),
    invitados: async () => ok(await sb.from('invitaciones').select('id,correo').order('creada_en')),
    invitar: async (correo) => ok(await sb.from('invitaciones').insert({ familia_id: familiaId, correo: correo.trim().toLowerCase() })),
    anularInvitacion: async (id) => ok(await sb.from('invitaciones').delete().eq('id', id)),
    crearFamilia: async (nombre) => ok(await sb.rpc('crear_familia', { p_nombre: nombre })),
    misInvitaciones: async () => ok(await sb.rpc('mis_invitaciones')),
    aceptar: async (id) => ok(await sb.rpc('aceptar_invitacion', { p_id: id })),
    salir: async () => ok(await sb.rpc('salir_de_familia')),
    quitar: async (id) => ok(await sb.rpc('quitar_miembro', { p_user: id })),
    async listar() {
      const todo = [];
      for (let i = 0; ; i += 1000) {
        const p = ok(await sb.from('tickets').select('*').order('fecha_compra', { ascending: false }).order('id').range(i, i + 999));
        todo.push(...p);
        if (p.length < 1000) return todo;
      }
    },
    async guardar(t, foto) {
      if (!foto) { ok(await sb.from('tickets').update(t).eq('id', t.id)); return; }
      const foto_ruta = `${familiaId}/${crypto.randomUUID()}.jpg`;
      ok(await fotos().upload(foto_ruta, foto, { contentType: 'image/jpeg' }));
      const r = await sb.from('tickets').insert({ ...t, familia_id: familiaId, foto_ruta });
      if (r.error) { await fotos().remove([foto_ruta]); throw r.error; }
    },
    async borrar(t) {
      ok(await sb.from('tickets').delete().eq('id', t.id));
      await fotos().remove([t.foto_ruta]);
    },
    foto: async (t) => ok(await fotos().download(t.foto_ruta)),
    async analizar(foto, voz, hoy) {
      const { data, error } = await sb.functions.invoke('analizar-ticket', { body: { imagen: await aBase64(foto), voz, hoy } });
      if (error) {
        const cuerpo = await error.context?.json?.().catch(() => null);
        throw new Error(cuerpo?.error || 'No se ha podido leer el ticket. Inténtalo otra vez.');
      }
      return data;
    },
  };
}

function aBase64(blob) {
  return new Promise((ok, mal) => {
    const l = new FileReader();
    l.onload = () => ok(l.result.split(',')[1]);
    l.onerror = () => mal(l.error);
    l.readAsDataURL(blob);
  });
}

export const datos = enNube ? almacenNube() : almacenLocal();
