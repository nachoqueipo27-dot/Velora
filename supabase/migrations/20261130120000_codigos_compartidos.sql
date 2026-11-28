-- Base compartida de códigos de barras (desde 3.4.0). Solo código y nombre de productos con código
-- de fabricante (EAN-13/EAN-8/UPC con dígito válido, sin los prefijos internos 20–29): nunca precios,
-- costos, stock ni nada más del comercio. La leen y la escriben las Edge Functions `buscar-codigo` y
-- `aportar-codigos` (clave de servicio, con el token de licencia y el soporte al día). RLS sin políticas.

-- El nombre más votado de cada código. veces: cuántos comercios lo usan con ese nombre.
create table public.codigos_compartidos (
  codigo      text primary key check (codigo ~ '^\d{8}$|^\d{12,13}$'),
  nombre      text not null check (char_length(nombre) between 2 and 120),
  veces       int not null default 1,
  actualizado timestamptz not null default now()
);

-- Un voto por comercio (licencia) y código: el último nombre que le puso.
create table public.codigos_aportes (
  codigo        text not null,
  licencia_id   bigint not null references public.licencias on delete cascade,
  nombre        text not null,
  nombre_normal text not null,
  creado        timestamptz not null default now(),
  primary key (codigo, licencia_id)
);
create index codigos_aportes_codigo on public.codigos_aportes (codigo, nombre_normal);

-- Lo que respondió Open Food Facts (para no volver a preguntar). nombre null = no lo tenía.
create table public.codigos_off (
  codigo     text primary key,
  nombre     text,
  consultado timestamptz not null default now()
);

-- Límite por licencia y por día (búsquedas y aportes).
create table public.codigos_uso (
  licencia_id bigint not null references public.licencias on delete cascade,
  dia         date not null,
  buscadas    int not null default 0,
  aportadas   int not null default 0,
  primary key (licencia_id, dia)
);

alter table public.codigos_compartidos enable row level security;
alter table public.codigos_aportes     enable row level security;
alter table public.codigos_off         enable row level security;
alter table public.codigos_uso         enable row level security;
revoke all on public.codigos_compartidos, public.codigos_aportes, public.codigos_off, public.codigos_uso
  from anon, authenticated;

-- Suma uso del día y devuelve el total (atómico). Las Edge Functions cortan si pasa el límite.
create or replace function public.sumar_uso_codigos(p_licencia bigint, p_buscadas int, p_aportadas int)
returns table (buscadas int, aportadas int)
language sql security definer set search_path = public as $$
  insert into public.codigos_uso as u (licencia_id, dia, buscadas, aportadas)
  values (p_licencia, (now() at time zone 'America/Argentina/Buenos_Aires')::date, p_buscadas, p_aportadas)
  on conflict (licencia_id, dia) do update
    set buscadas = u.buscadas + excluded.buscadas, aportadas = u.aportadas + excluded.aportadas
  returning u.buscadas, u.aportadas;
$$;

-- Guarda los votos de un comercio ([{codigo, nombre}], ya validados) y recalcula el nombre más
-- votado de esos códigos (a igual cantidad de votos, el más reciente). Devuelve cuántos guardó.
create or replace function public.aportar_codigos(p_licencia bigint, p_items jsonb)
returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  insert into public.codigos_aportes as a (codigo, licencia_id, nombre, nombre_normal, creado)
  select distinct on (x->>'codigo') x->>'codigo', p_licencia, x->>'nombre',
         lower(regexp_replace(trim(x->>'nombre'), '\s+', ' ', 'g')), now()
  from jsonb_array_elements(p_items) x
  on conflict (codigo, licencia_id) do update
    set nombre = excluded.nombre, nombre_normal = excluded.nombre_normal, creado = excluded.creado
    where a.nombre is distinct from excluded.nombre;
  get diagnostics n = row_count;

  insert into public.codigos_compartidos as c (codigo, nombre, veces, actualizado)
  select distinct on (g.codigo) g.codigo, g.nombre, g.votos, now()
  from (
    select a.codigo, count(*)::int as votos, max(a.creado) as ultimo,
           (array_agg(a.nombre order by a.creado desc))[1] as nombre
    from public.codigos_aportes a
    where a.codigo in (select x->>'codigo' from jsonb_array_elements(p_items) x)
    group by a.codigo, a.nombre_normal
  ) g
  order by g.codigo, g.votos desc, g.ultimo desc
  on conflict (codigo) do update
    set nombre = excluded.nombre, veces = excluded.veces, actualizado = now();
  return n;
end;
$$;

revoke all on function public.sumar_uso_codigos(bigint, int, int) from public, anon, authenticated;
revoke all on function public.aportar_codigos(bigint, jsonb) from public, anon, authenticated;
grant execute on function public.sumar_uso_codigos(bigint, int, int) to service_role;
grant execute on function public.aportar_codigos(bigint, jsonb) to service_role;
