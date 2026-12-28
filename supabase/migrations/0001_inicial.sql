-- Almacén de tickets: familias con código, tickets y fotos.
-- Cada dispositivo tiene una sesión anónima y pertenece a una sola familia; solo ve los datos de esa familia.

create function public.codigo_nuevo() returns text
language sql volatile set search_path = '' as $$
  -- 16 letras de un alfabeto de 32 (80 bits de azar), sin I, O, 0 ni 1. Los octetos 6 y 8 del uuid no son del todo aleatorios.
  with u as (select uuid_send(gen_random_uuid()) || uuid_send(gen_random_uuid()) as b)
  select string_agg(substr('ABCDEFGHJKLMNPQRSTUVWXYZ23456789', (get_byte(u.b, n) & 31) + 1, 1), '' order by n)
  from u, unnest(array[0,1,2,3,4,5,10,11,16,17,18,19,20,21,26,27]) n
$$;

create table public.familias (
  id uuid primary key default gen_random_uuid(),
  nombre text not null check (length(trim(nombre)) between 1 and 60),
  codigo text not null unique default public.codigo_nuevo(),
  creada_en timestamptz not null default now()
);

create table public.miembros (
  user_id uuid primary key references auth.users(id) on delete cascade,
  familia_id uuid not null references public.familias(id) on delete cascade,
  nombre text not null check (length(trim(nombre)) between 1 and 40),
  rol text not null default 'miembro' check (rol in ('admin', 'miembro')),
  unido_en timestamptz not null default now()
);
create index on public.miembros (familia_id);

create table public.tickets (
  id uuid primary key,
  familia_id uuid not null references public.familias(id) on delete cascade,
  creado_por uuid default auth.uid() references auth.users(id) on delete set null,
  subido_por text, -- nombre de quien lo subió; lo pone el servidor y se conserva aunque esa persona salga de la familia
  creado_en timestamptz not null default now(),
  -- Una devolución es otro ticket: fecha_compra es el día en que se devolvió e importe lo reembolsado.
  tipo text not null default 'compra' check (tipo in ('compra','devolucion')),
  compra_id uuid,
  devuelto_todo boolean not null default false,
  producto text not null,
  articulos text[] not null default '{}',
  categoria text not null check (categoria in ('bien_nuevo','segunda_mano','contenido_digital','sin_garantia')),
  comercio text not null,
  fecha_compra date not null,
  importe numeric(10,2),
  forma_pago text check (forma_pago in ('tarjeta','efectivo') or (forma_pago = 'vale' and tipo = 'devolucion')),
  tipo_tarjeta text,
  garantia_indicada_meses int check (garantia_indicada_meses between 0 and 600),
  tiene_garantia boolean not null,
  garantia_meses int not null,
  garantia_origen text not null check (garantia_origen in ('indicada','legal','ninguna')),
  garantia_hasta date,
  transcripcion text,
  foto_ruta text not null,
  unique (id, familia_id),
  check (tipo = 'devolucion' or (compra_id is null and not devuelto_todo)),
  check (compra_id <> id),
  -- La compra tiene que ser de la misma familia. Si se borra, la devolución se conserva sin relacionar.
  foreign key (compra_id, familia_id) references public.tickets (id, familia_id) on delete set null (compra_id)
);
create index on public.tickets (compra_id);
create index on public.tickets (familia_id, fecha_compra desc);

-- Funciones --------------------------------------------------------------------

create function public.mi_familia() returns uuid
language sql stable security definer set search_path = '' as
$$ select familia_id from public.miembros where user_id = auth.uid() $$;

create function public.soy_admin() returns boolean
language sql stable security definer set search_path = '' as
$$ select exists (select 1 from public.miembros where user_id = auth.uid() and rol = 'admin') $$;

-- Quién subió cada ticket lo decide el servidor, y al cambiar el ticket no se puede alterar.
create function public.anotar_quien() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    new.subido_por := (select nombre from public.miembros where user_id = auth.uid());
  else
    new.subido_por := old.subido_por;
    if new.creado_por is not null then new.creado_por := old.creado_por; end if; -- queda vacío si se borra el usuario
  end if;
  return new;
end $$;
create trigger anotar_quien before insert or update on public.tickets for each row execute function public.anotar_quien();

create function public.crear_familia(p_nombre text, p_persona text) returns void
language plpgsql security definer set search_path = '' as $$
declare f uuid;
begin
  if auth.uid() is null then raise exception 'Hay que iniciar sesión'; end if;
  if public.mi_familia() is not null then raise exception 'Este dispositivo ya está en una familia'; end if;
  insert into public.familias (nombre) values (trim(p_nombre)) returning id into f;
  insert into public.miembros (user_id, familia_id, nombre, rol) values (auth.uid(), f, trim(p_persona), 'admin');
end $$;

create function public.entrar_en_familia(p_codigo text, p_persona text) returns void
language plpgsql security definer set search_path = '' as $$
declare f uuid;
begin
  if auth.uid() is null then raise exception 'Hay que iniciar sesión'; end if;
  if public.mi_familia() is not null then raise exception 'Este dispositivo ya está en una familia'; end if;
  select id into f from public.familias where codigo = regexp_replace(upper(p_codigo), '[^A-Z0-9]', '', 'g') for update;
  if f is null then raise exception 'Ese código no existe. Revísalo'; end if;
  -- Si no queda nadie que administre (todos salieron), administra quien vuelve a entrar.
  insert into public.miembros (user_id, familia_id, nombre, rol) values (auth.uid(), f, trim(p_persona),
    case when exists (select 1 from public.miembros where familia_id = f and rol = 'admin') then 'miembro' else 'admin' end);
end $$;

-- Al salir, los tickets se quedan en la familia: se vuelve a entrar con el código.
create function public.salir_de_familia() returns void
language plpgsql security definer set search_path = '' as $$
declare f uuid := public.mi_familia();
begin
  if f is null then return; end if;
  perform 1 from public.familias where id = f for update;
  delete from public.miembros where user_id = auth.uid();
  if not exists (select 1 from public.miembros where familia_id = f and rol = 'admin') then
    update public.miembros set rol = 'admin' where user_id =
      (select user_id from public.miembros where familia_id = f order by unido_en, user_id limit 1);
  end if;
end $$;

create function public.cambiar_codigo() returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.soy_admin() then raise exception 'Solo puede hacerlo quien administra la familia'; end if;
  update public.familias set codigo = public.codigo_nuevo() where id = public.mi_familia();
end $$;

-- Quitar a alguien cambia también el código, para que no pueda volver a entrar.
create function public.quitar_miembro(p_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.soy_admin() or p_user = auth.uid() then raise exception 'No permitido'; end if;
  delete from public.miembros where user_id = p_user and familia_id = public.mi_familia();
  if found then perform public.cambiar_codigo(); end if;
end $$;

-- Permisos -----------------------------------------------------------------------

alter table public.familias enable row level security;
alter table public.miembros enable row level security;
alter table public.tickets enable row level security;

revoke all on public.familias, public.miembros, public.tickets from anon, authenticated;
grant select on public.familias, public.miembros to authenticated;
grant select, insert, update, delete on public.tickets to authenticated;

create policy ver on public.familias for select to authenticated using (id = (select public.mi_familia()));
create policy ver on public.miembros for select to authenticated using (familia_id = (select public.mi_familia()));

create policy ver on public.tickets for select to authenticated using (familia_id = (select public.mi_familia()));
create policy crear on public.tickets for insert to authenticated
  with check (familia_id = (select public.mi_familia()) and creado_por = auth.uid());
create policy cambiar on public.tickets for update to authenticated
  using (familia_id = (select public.mi_familia())) with check (familia_id = (select public.mi_familia()));
create policy borrar on public.tickets for delete to authenticated using (familia_id = (select public.mi_familia()));

revoke execute on all functions in schema public from public, anon, authenticated;
grant execute on function public.mi_familia(), public.soy_admin(), public.crear_familia(text, text),
  public.entrar_en_familia(text, text), public.salir_de_familia(), public.cambiar_codigo(),
  public.quitar_miembro(uuid) to authenticated;

-- Fotos: carpeta privada, una subcarpeta por familia --------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('tickets', 'tickets', false, 2097152, array['image/jpeg']);

create policy tickets_ver on storage.objects for select to authenticated
  using (bucket_id = 'tickets' and (storage.foldername(name))[1] = (select public.mi_familia())::text);
create policy tickets_subir on storage.objects for insert to authenticated
  with check (bucket_id = 'tickets' and (storage.foldername(name))[1] = (select public.mi_familia())::text);
create policy tickets_borrar on storage.objects for delete to authenticated
  using (bucket_id = 'tickets' and (storage.foldername(name))[1] = (select public.mi_familia())::text);
