// Prueba la función con Supabase y Anthropic simulados: no gasta dinero.
import { assertEquals as igual } from 'jsr:@std/assert@1';
import { atender } from '../supabase/functions/analizar-ticket/index.ts';

let cuerpoIA: Record<string, unknown> = {};
let permitido = true;
let respuesta: Record<string, unknown> = {};
const falso = Deno.serve({ port: 0, onListen() {} }, async (r) => {
  const p = new URL(r.url).pathname;
  if (p === '/auth/v1/user') {
    return r.headers.get('authorization') === 'Bearer bueno'
      ? Response.json({ id: '1', email: 'a@x.es', aud: 'authenticated' }) : Response.json({ msg: 'no' }, { status: 401 });
  }
  if (p === '/rest/v1/rpc/consumir_uso_ia') return Response.json(permitido);
  cuerpoIA = await r.json();
  return Response.json({ id: 'm', type: 'message', role: 'assistant', model: 'claude-opus-5-6', stop_reason: 'end_turn', usage: {}, content: [{ type: 'text', text: JSON.stringify(respuesta) }] });
});
const base = `http://127.0.0.1:${falso.addr.port}`;
Deno.env.set('SUPABASE_URL', base);
Deno.env.set('SUPABASE_ANON_KEY', 'publica');
Deno.env.set('ANTHROPIC_API_KEY', 'falsa');
Deno.env.set('ANTHROPIC_BASE_URL', base);
const pedir = (token: string, cuerpo: unknown) => atender(new Request('http://x/', { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: JSON.stringify(cuerpo) }));

Deno.test({ name: 'función analizar-ticket', sanitizeOps: false, sanitizeResources: false, fn: async () => {
  const entrada = { imagen: 'A'.repeat(200), voz: 'una lavadora', hoy: '2026-12-28' };
  respuesta = { producto: 'Lavadora', categoria: 'bien_nuevo', comercio: 'MediaMarkt', fecha_compra: '2026-03-10', importe: 449, forma_pago: 'tarjeta', tipo_tarjeta: 'Visa débito', garantia_indicada_meses: null };
  igual((await pedir('malo', entrada)).status, 401);
  igual((await pedir('bueno', { ...entrada, imagen: '<x>' })).status, 400);
  const r = await pedir('bueno', entrada);
  igual([r.status, await r.json()], [200, respuesta]);
  igual(cuerpoIA.model, 'claude-opus-5-6');
  respuesta = { ...respuesta, fecha_compra: '2027-01-01' };
  igual((await (await pedir('bueno', entrada)).json()).fecha_compra, null);
  respuesta = { producto: 'incompleto' };
  igual((await pedir('bueno', entrada)).status, 502);
  permitido = false;
  igual((await pedir('bueno', entrada)).status, 429);
  await falso.shutdown();
} });
