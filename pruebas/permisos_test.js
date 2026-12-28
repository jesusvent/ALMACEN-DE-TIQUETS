// Ejecuta la migración real en un Postgres en memoria y comprueba quién puede ver y cambiar qué.
import { PGlite } from 'npm:@electric-sql/pglite@0.3';
import { assertEquals as igual, assertRejects as falla } from 'jsr:@std/assert@1';

const U = (n) => `00000000-0000-0000-0000-00000000000${n}`;
Deno.test({ name: 'permisos entre familias', sanitizeResources: false, sanitizeOps: false, fn: async () => {
  const db = new PGlite();
  await db.exec(`
    create role anon; create role authenticated;
    create schema auth; create schema storage;
    create table auth.users (id uuid primary key, email text, email_confirmed_at timestamptz);
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('app.uid', true), '')::uuid $$;
    create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
    create table storage.objects (id uuid default gen_random_uuid(), bucket_id text, name text);
    alter table storage.objects enable row level security;
    create function storage.foldername(n text) returns text[] language sql immutable as $$ select (string_to_array(n, '/'))[1:array_length(string_to_array(n, '/'), 1) - 1] $$;
    grant usage on schema public, auth, storage to anon, authenticated;
    grant all on storage.objects to authenticated;
    grant execute on all functions in schema auth, storage to anon, authenticated;
    insert into auth.users values ('${U(1)}','Ana@x.es',now()),('${U(2)}','beto@x.es',now()),('${U(3)}','carla@x.es',now()),('${U(4)}','dani@x.es',null);`);
  await db.exec(await Deno.readTextFile(new URL('../supabase/migrations/0001_inicial.sql', import.meta.url)));
  const como = async (n, sql, p = []) => {
    await db.exec(`reset role; select set_config('app.uid', '${n ? U(n) : ''}', false); set role ${n ? 'authenticated' : 'anon'};`);
    try { return (await db.query(sql, p)).rows; } finally { await db.exec('reset role'); }
  };
  const nuevo = (n, f, id) => como(n, `insert into tickets (id, familia_id, producto, categoria, comercio, fecha_compra, tiene_garantia, garantia_meses, garantia_origen, foto_ruta)
    values ($1, $2, 'Lavadora', 'bien_nuevo', 'Tienda', '2026-01-01', true, 36, 'legal', 'f/x.jpg')`, [id, f]);

  const [{ crear_familia: fa }] = await como(1, `select crear_familia('A')`);
  const [{ crear_familia: fc }] = await como(3, `select crear_familia('C')`);
  await falla(() => como(1, `select crear_familia('otra')`));
  await falla(() => como(4, `select crear_familia('sin verificar')`));

  // Invitar y unirse, solo con el correo invitado
  await como(1, `insert into invitaciones (familia_id, correo) values ($1, 'beto@x.es')`, [fa]);
  await falla(() => como(1, `insert into invitaciones (familia_id, correo) values ($1, 'z@x.es')`, [fc]));
  const [inv] = await como(2, `select * from mis_invitaciones()`);
  igual(inv.familia, 'A');
  await falla(() => como(4, `select aceptar_invitacion($1)`, [inv.id]));
  await como(2, `select aceptar_invitacion($1)`, [inv.id]);
  igual((await como(2, `select * from miembros`)).length, 2);
  await falla(() => como(2, `insert into invitaciones (familia_id, correo) values ($1, 'z@x.es')`, [fa]));
  await falla(() => como(2, `update miembros set rol = 'admin'`));

  // Tickets: compartidos dentro, invisibles fuera
  await nuevo(1, fa, U(7));
  await falla(() => nuevo(3, fa, U(8)));
  igual((await como(2, `select * from tickets`)).length, 1);
  igual((await como(3, `select * from tickets`)).length, 0);
  igual((await como(3, `update tickets set producto = 'x' returning id`)).length, 0);
  igual((await como(3, `delete from tickets returning id`)).length, 0);
  await falla(() => como(2, `update tickets set familia_id = $1`, [fc]));
  await falla(() => como(0, `select * from tickets`));
  await falla(() => como(0, `select mis_invitaciones()`));

  // Fotos
  await como(1, `insert into storage.objects (bucket_id, name) values ('tickets', $1)`, [`${fa}/1.jpg`]);
  await falla(() => como(3, `insert into storage.objects (bucket_id, name) values ('tickets', $1)`, [`${fa}/2.jpg`]));
  igual((await como(2, `select * from storage.objects`)).length, 1);
  igual((await como(3, `select * from storage.objects`)).length, 0);

  // Límite de lecturas, bajas y salida
  igual((await como(1, `select consumir_uso_ia(2) v`))[0].v, true);
  igual((await como(2, `select consumir_uso_ia(2) v`))[0].v, true);
  igual((await como(1, `select consumir_uso_ia(2) v`))[0].v, false);
  await falla(() => como(2, `select quitar_miembro($1)`, [U(1)]));
  await como(1, `select salir_de_familia()`);
  igual((await como(2, `select rol from miembros`))[0].rol, 'admin');
  igual((await como(1, `select * from tickets`)).length, 0);
  await falla(() => como(2, `select salir_de_familia()`));
  await como(3, `select salir_de_familia()`);
  igual((await db.query('select count(*)::int n from familias')).rows[0].n, 1);
} });
