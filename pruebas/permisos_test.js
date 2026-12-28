// Ejecuta la migración real en un Postgres en memoria y comprueba quién puede ver y cambiar qué.
import { PGlite } from 'npm:@electric-sql/pglite@0.3';
import { assertEquals as igual, assertMatch, assertNotEquals as distinto, assertRejects as falla } from 'jsr:@std/assert@1';

const U = (n) => `00000000-0000-0000-0000-00000000000${n}`;
Deno.test({ name: 'permisos entre familias', sanitizeResources: false, sanitizeOps: false, fn: async () => {
  const db = new PGlite();
  await db.exec(`
    create role anon; create role authenticated;
    create schema auth; create schema storage;
    create table auth.users (id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('app.uid', true), '')::uuid $$;
    create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
    create table storage.objects (id uuid default gen_random_uuid(), bucket_id text, name text);
    alter table storage.objects enable row level security;
    create function storage.foldername(n text) returns text[] language sql immutable as $$ select (string_to_array(n, '/'))[1:array_length(string_to_array(n, '/'), 1) - 1] $$;
    grant usage on schema public, auth, storage to anon, authenticated;
    grant all on storage.objects to authenticated;
    grant execute on all functions in schema auth, storage to anon, authenticated;
    alter default privileges in schema public grant execute on functions to anon, authenticated;
    insert into auth.users values ('${U(1)}'),('${U(2)}'),('${U(3)}'),('${U(4)}');`);
  await db.exec(await Deno.readTextFile(new URL('../supabase/migrations/0001_inicial.sql', import.meta.url)));
  const como = async (n, sql, p = []) => {
    await db.exec(`reset role; select set_config('app.uid', '${n ? U(n) : ''}', false); set role ${n ? 'authenticated' : 'anon'};`);
    try { return (await db.query(sql, p)).rows; } finally { await db.exec('reset role'); }
  };
  const nuevo = (n, f, id) => como(n, `insert into tickets (id, familia_id, producto, categoria, comercio, fecha_compra, tiene_garantia, garantia_meses, garantia_origen, foto_ruta)
    values ($1, $2, 'Lavadora', 'bien_nuevo', 'Tienda', '2026-01-01', true, 36, 'legal', 'f/x.jpg')`, [id, f]);
  const familia = async (n) => (await como(n, 'select * from familias'))[0];

  await como(1, `select crear_familia('A', 'Ana')`);
  await como(3, `select crear_familia('C', 'Carla')`);
  const fa = await familia(1);
  const fc = await familia(3);
  assertMatch(fa.codigo, /^[A-HJ-NP-Z2-9]{16}$/);
  distinto(fa.codigo, fc.codigo);
  await falla(() => como(1, `select crear_familia('otra', 'Ana')`));
  await falla(() => como(0, `select crear_familia('x', 'x')`));

  // Entrar solo con el código, aunque se escriba con guiones o en minúsculas
  await falla(() => como(2, `select entrar_en_familia('AAAABBBBCCCCDDDD', 'Beto')`));
  await falla(() => como(2, `select entrar_en_familia('', 'Beto')`));
  igual(await familia(2), undefined);
  await como(2, `select entrar_en_familia($1, 'Beto')`, [fa.codigo.toLowerCase().replace(/(.{4})(?=.)/g, '$1-')]);
  igual((await como(2, `select nombre from miembros order by nombre`)).map((x) => x.nombre), ['Ana', 'Beto']);
  await falla(() => como(2, `update miembros set rol = 'admin'`));
  await falla(() => como(2, `insert into miembros values ('${U(4)}', '${fa.id}', 'x', 'admin')`));
  await falla(() => como(2, `update familias set codigo = 'x'`));
  await falla(() => como(2, `select cambiar_codigo()`));
  await falla(() => como(2, `select codigo_nuevo()`));

  // Tickets: compartidos dentro, invisibles fuera
  await nuevo(1, fa.id, U(7));
  await falla(() => nuevo(3, fa.id, U(8)));
  igual((await como(2, `select * from tickets`)).length, 1);
  igual((await como(3, `select * from tickets`)).length, 0);
  igual((await como(3, `select * from familias`)).length, 1);
  igual((await como(4, `select * from tickets`)).length, 0);
  igual((await como(3, `update tickets set producto = 'x' returning id`)).length, 0);
  igual((await como(3, `delete from tickets returning id`)).length, 0);
  await falla(() => como(2, `update tickets set familia_id = $1`, [fc.id]));
  await falla(() => como(0, `select * from tickets`));
  await falla(() => como(0, `select * from familias`));

  // Quién lo subió: lo pone el servidor y nadie lo cambia
  const quien = async (id) => (await como(1, `select subido_por, creado_por from tickets where id = $1`, [id]))[0];
  igual(await quien(U(7)), { subido_por: 'Ana', creado_por: U(1) });
  await como(2, `update tickets set producto = 'Lavadora 9 kg', subido_por = 'Beto', creado_por = '${U(2)}' where id = $1`, [U(7)]);
  igual(await quien(U(7)), { subido_por: 'Ana', creado_por: U(1) });
  await nuevo(2, fa.id, U(5));
  igual((await quien(U(5))).subido_por, 'Beto');
  await db.query(`update tickets set creado_por = null where id = $1`, [U(5)]);
  igual(await quien(U(5)), { subido_por: 'Beto', creado_por: null });
  await como(1, `delete from tickets where id = $1`, [U(5)]);

  // Devoluciones: solo de una compra de la misma familia; al borrar la compra se conservan
  const devolver = (n, f, id, compra, tipo = 'devolucion') => como(n, `insert into tickets (id, familia_id, tipo, compra_id, producto, categoria, comercio, fecha_compra, forma_pago, tiene_garantia, garantia_meses, garantia_origen, foto_ruta)
    values ($1, $2, $4, $3, 'Lavadora', 'sin_garantia', 'Tienda', '2026-01-05', 'vale', false, 0, 'ninguna', 'f/d.jpg')`, [id, f, compra, tipo]);
  await devolver(2, fa.id, U(9), U(7));
  await falla(() => devolver(3, fc.id, U(8), U(7)));
  await falla(() => devolver(1, fa.id, U(8), null, 'compra'));
  await nuevo(1, fa.id, U(6));
  await como(1, `update tickets set compra_id = $1 where id = $2`, [U(6), U(9)]);
  await como(1, `delete from tickets where id = $1`, [U(6)]);
  igual((await como(1, `select compra_id, familia_id from tickets where id = $1`, [U(9)])), [{ compra_id: null, familia_id: fa.id }]);
  await como(1, `delete from tickets where id = $1`, [U(9)]);

  // Fotos
  await como(1, `insert into storage.objects (bucket_id, name) values ('tickets', $1)`, [`${fa.id}/1.jpg`]);
  await falla(() => como(3, `insert into storage.objects (bucket_id, name) values ('tickets', $1)`, [`${fa.id}/2.jpg`]));
  igual((await como(2, `select * from storage.objects`)).length, 1);
  igual((await como(3, `select * from storage.objects`)).length, 0);

  // Quitar a alguien cambia el código; al salir quedan los tickets y se puede volver
  await falla(() => como(2, `select quitar_miembro($1)`, [U(1)]));
  await como(1, `select quitar_miembro($1)`, [U(2)]);
  igual((await como(2, `select * from tickets`)).length, 0);
  await falla(() => como(2, `select entrar_en_familia($1, 'Beto')`, [fa.codigo]));
  const codigo = (await familia(1)).codigo;
  await como(2, `select entrar_en_familia($1, 'Beto')`, [codigo]);
  await como(1, `select salir_de_familia()`);
  igual((await como(2, `select rol from miembros`)), [{ rol: 'admin' }]);
  await como(2, `select salir_de_familia()`);
  await como(1, `select entrar_en_familia($1, 'Ana')`, [codigo]);
  igual((await como(1, `select rol from miembros`)), [{ rol: 'admin' }]);
  igual((await como(1, `select * from tickets`)).length, 1);
} });
