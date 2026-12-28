-- Almacén de tickets: tablas, permisos y fotos.
-- Cada persona pertenece a una sola familia y solo ve los datos de esa familia.

create table public.familias (
  id uuid primary key default gen_random_uuid(),
  nombre text not null check (length(trim(nombre)) between 1 and 60),
  creada_en timestamptz not null default now()
);

create table public.miembros (
  user_id uuid primary key references auth.users(id) on delete cascade,
  familia_id uuid not null references public.familias(id) on delete cascade,
  correo text not null,
  rol text not null default 'miembro' check (rol in ('admin', 'miembro')),
  unido_en timestamptz not null default now()
);
create index on public.miembros (familia_id);

create table public.invitaciones (
  id uuid primary key default gen_random_uuid(),
  familia_id uuid not null references public.familias(id) on delete cascade,
  correo text not null check (correo = lower(trim(correo)) and correo like '%_@_%'),
  creada_en timestamptz not null default now(),
  unique (familia_id, correo)
);

create table public.tickets (
  id uuid primary key,
  familia_id uuid not null references public.familias(id) on delete cascade,
  creado_por uuid default auth.uid() references auth.users(id) on delete set null,
  creado_en timestamptz not null default now(),
  producto text not null,
  categoria text not null check (categoria in ('bien_nuevo','segunda_mano','contenido_digital','sin_garantia')),
  comercio text not null,
  fecha_compra date not null,
  importe numeric(10,2),
  forma_pago text check (forma_pago in ('tarjeta','efectivo')),
  tipo_tarjeta text,
  garantia_indicada_meses int check (garantia_indicada_meses between 0 and 600),
  tiene_garantia boolean not null,
  garantia_meses int not null,
  garantia_origen text not null check (garantia_origen in ('indicada','legal','ninguna')),
  garantia_hasta date,
  transcripcion text,
  foto_ruta text not null
);
create index on public.tickets (familia_id, fecha_compra desc);

create table public.uso_ia (
  familia_id uuid not null references public.familias(id) on delete cascade,
  dia date not null default current_date,
  veces int not null default 0,
  primary key (familia_id, dia)
);

-- Funciones auxiliares -------------------------------------------------------

create function public.mi_familia() returns uuid
language sql stable security definer set search_path = '' as
$$ select familia_id from public.miembros where user_id = auth.uid() $$;

create function public.soy_admin() returns boolean
language sql stable security definer set search_path = '' as
$$ select exists (select 1 from public.miembros where user_id = auth.uid() and rol = 'admin') $$;

-- Correo verificado de quien llama: se lee de auth.users, no de lo que envíe la app.
create function public.mi_correo() returns text
language sql stable security definer set search_path = '' as
$$ select lower(email) from auth.users where id = auth.uid() and email_confirmed_at is not null $$;

create function public.crear_familia(p_nombre text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare f uuid;
begin
  if public.mi_correo() is null then raise exception 'Hay que iniciar sesión'; end if;
  if public.mi_familia() is not null then raise exception 'Ya perteneces a una familia'; end if;
  insert into public.familias (nombre) values (trim(p_nombre)) returning id into f;
  insert into public.miembros (user_id, familia_id, correo, rol)
    values (auth.uid(), f, public.mi_correo(), 'admin');
  return f;
end $$;

create function public.mis_invitaciones() returns table (id uuid, familia text)
language sql stable security definer set search_path = '' as
$$ select i.id, f.nombre from public.invitaciones i
   join public.familias f on f.id = i.familia_id
   where i.correo = public.mi_correo() $$;

create function public.aceptar_invitacion(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare f uuid;
begin
  if public.mi_familia() is not null then raise exception 'Ya perteneces a una familia'; end if;
  delete from public.invitaciones where id = p_id and correo = public.mi_correo()
    returning familia_id into f;
  if f is null then raise exception 'La invitación ya no es válida'; end if;
  insert into public.miembros (user_id, familia_id, correo) values (auth.uid(), f, public.mi_correo());
end $$;

create function public.salir_de_familia() returns void
language plpgsql security definer set search_path = '' as $$
declare f uuid := public.mi_familia(); otros int;
begin
  if f is null then return; end if;
  perform 1 from public.familias where id = f for update;
  select count(*) into otros from public.miembros where familia_id = f and user_id <> auth.uid();
  if otros = 0 then
    if exists (select 1 from public.tickets where familia_id = f) then
      raise exception 'Eres la última persona de la familia: borra antes los tickets';
    end if;
    delete from public.familias where id = f;
    return;
  end if;
  delete from public.miembros where user_id = auth.uid();
  -- La familia nunca se queda sin administrador.
  if not exists (select 1 from public.miembros where familia_id = f and rol = 'admin') then
    update public.miembros set rol = 'admin' where user_id =
      (select user_id from public.miembros where familia_id = f order by unido_en limit 1);
  end if;
end $$;

create function public.quitar_miembro(p_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.soy_admin() or p_user = auth.uid() then raise exception 'No permitido'; end if;
  delete from public.miembros where user_id = p_user and familia_id = public.mi_familia();
end $$;

-- Límite diario de lecturas con IA por familia, para acotar el gasto.
create function public.consumir_uso_ia(p_limite int) returns boolean
language plpgsql security definer set search_path = '' as $$
declare f uuid := public.mi_familia(); n int;
begin
  if f is null then return false; end if;
  insert into public.uso_ia (familia_id, veces) values (f, 1)
    on conflict (familia_id, dia) do update set veces = public.uso_ia.veces + 1
    returning veces into n;
  return n <= p_limite;
end $$;

-- Permisos -------------------------------------------------------------------

alter table public.familias enable row level security;
alter table public.miembros enable row level security;
alter table public.invitaciones enable row level security;
alter table public.tickets enable row level security;
alter table public.uso_ia enable row level security;

revoke all on public.familias, public.miembros, public.invitaciones, public.tickets, public.uso_ia from anon, authenticated;
grant select on public.familias, public.miembros to authenticated;
grant select, insert, delete on public.invitaciones to authenticated;
grant select, insert, update, delete on public.tickets to authenticated;

create policy ver on public.familias for select to authenticated using (id = (select public.mi_familia()));
create policy ver on public.miembros for select to authenticated using (familia_id = (select public.mi_familia()));

create policy ver on public.invitaciones for select to authenticated using (familia_id = (select public.mi_familia()));
create policy crear on public.invitaciones for insert to authenticated
  with check (familia_id = (select public.mi_familia()) and (select public.soy_admin()));
create policy borrar on public.invitaciones for delete to authenticated
  using (familia_id = (select public.mi_familia()) and (select public.soy_admin()));

create policy ver on public.tickets for select to authenticated using (familia_id = (select public.mi_familia()));
create policy crear on public.tickets for insert to authenticated
  with check (familia_id = (select public.mi_familia()) and creado_por = auth.uid());
create policy cambiar on public.tickets for update to authenticated
  using (familia_id = (select public.mi_familia())) with check (familia_id = (select public.mi_familia()));
create policy borrar on public.tickets for delete to authenticated using (familia_id = (select public.mi_familia()));

revoke execute on all functions in schema public from public, anon;
grant execute on function public.mi_familia(), public.soy_admin(), public.crear_familia(text),
  public.mis_invitaciones(), public.aceptar_invitacion(uuid), public.salir_de_familia(),
  public.quitar_miembro(uuid), public.consumir_uso_ia(int), public.mi_correo() to authenticated;

-- Fotos: carpeta privada, una subcarpeta por familia ---------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('tickets', 'tickets', false, 5242880, array['image/jpeg']);

create policy tickets_ver on storage.objects for select to authenticated
  using (bucket_id = 'tickets' and (storage.foldername(name))[1] = (select public.mi_familia())::text);
create policy tickets_subir on storage.objects for insert to authenticated
  with check (bucket_id = 'tickets' and (storage.foldername(name))[1] = (select public.mi_familia())::text);
create policy tickets_borrar on storage.objects for delete to authenticated
  using (bucket_id = 'tickets' and (storage.foldername(name))[1] = (select public.mi_familia())::text);
