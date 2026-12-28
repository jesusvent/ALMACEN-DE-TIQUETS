// Dos almacenes con las mismas funciones: el del dispositivo (modo de prueba) y el de la familia (Supabase).
import { SUPABASE_URL, SUPABASE_CLAVE_PUBLICA } from './config.js';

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
    // En el modo de prueba no hay familia: el nombre se pregunta una vez y se recuerda en el dispositivo.
    nombre: () => localStorage.getItem('nombre') || '',
    ponerNombre: (n) => localStorage.setItem('nombre', n),
    async listar() {
      const t = await op('readonly', (s) => s.getAll());
      return t.sort((a, b) => b.fecha_compra.localeCompare(a.fecha_compra));
    },
    async guardar(t, foto) {
      const previo = foto ? null : await op('readonly', (s) => s.get(t.id));
      await op('readwrite', (s) => s.put({ ...t, foto: foto ?? previo?.foto, subido_por: foto ? this.nombre() : previo?.subido_por ?? null }));
    },
    async borrar(t) {
      const suyas = (await op('readonly', (s) => s.getAll())).filter((d) => d.compra_id === t.id);
      await op('readwrite', (s) => { suyas.forEach((d) => s.put({ ...d, compra_id: null })); return s.delete(t.id); });
    },
    foto: async (t) => (await op('readonly', (s) => s.get(t.id))).foto,
  };
}

// --- En la nube, compartido por la familia -----------------------------------
const TRADUCCION = [
  [/rate limit/i, 'Demasiados intentos. Espera un rato y vuelve a probar.'],
  [/anonymous sign-ins are disabled/i, 'Falta activar las sesiones anónimas en Supabase (ver LEEME.md).'],
  [/failed to fetch|network|load failed/i, 'No hay conexión con el servidor. Si lleváis tiempo sin usar la app, puede estar en pausa.'],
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
  // Cada dispositivo usa una sesión anónima, sin correo ni contraseña; lo que da acceso es el código.
  const conSesion = async () => {
    if (!(await sb.auth.getSession()).data.session) ok(await sb.auth.signInAnonymously());
  };
  return {
    sesion: async () => (await sb.auth.getSession()).data.session,
    async familia() {
      const f = ok(await sb.from('familias').select('id,nombre,codigo').maybeSingle());
      familiaId = f?.id ?? null;
      return f;
    },
    miembros: async () => ok(await sb.from('miembros').select('user_id,nombre,rol').order('unido_en')),
    async crearFamilia(nombre, persona) { await conSesion(); ok(await sb.rpc('crear_familia', { p_nombre: nombre, p_persona: persona })); },
    async entrar(codigo, persona) { await conSesion(); ok(await sb.rpc('entrar_en_familia', { p_codigo: codigo, p_persona: persona })); },
    salir: async () => ok(await sb.rpc('salir_de_familia')),
    quitar: async (id) => ok(await sb.rpc('quitar_miembro', { p_user: id })),
    cambiarCodigo: async () => ok(await sb.rpc('cambiar_codigo')),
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
  };
}

export const datos = enNube ? almacenNube() : almacenLocal();
