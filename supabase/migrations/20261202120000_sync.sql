-- Multi-local (2 de 4, desde 3.7.0): motor de sincronización.
-- Las PCs de una licencia multi-local comparten sus filas a través de una sola tabla, sync_filas:
-- cada fila es (licencia, tabla, uid) → datos (jsonb, con las referencias como uid). Cada subida
-- le asigna una versión nueva de una secuencia global; bajar es "versión > cursor".
-- Solo la usa la Edge Function `sync` (clave de servicio). RLS sin políticas.

create sequence public.sync_version;

create table public.sync_filas (
  licencia_id    bigint not null references public.licencias on delete cascade,
  tabla          text not null check (tabla ~ '^[a-z_]{2,40}$'),
  uid            text not null check (char_length(uid) between 8 and 64),
  datos          jsonb not null default '{}'::jsonb,
  borrado        boolean not null default false,
  local_id       uuid references public.locales,
  dispositivo_id bigint references public.dispositivos,
  version        bigint not null default nextval('public.sync_version'),
  actualizado_en timestamptz not null default now(),
  primary key (licencia_id, tabla, uid)
);
create index sync_filas_version on public.sync_filas (licencia_id, version);

alter table public.sync_filas enable row level security;
revoke all on public.sync_filas from anon, authenticated;
revoke all on sequence public.sync_version from anon, authenticated;

-- Cuándo sincronizó cada PC por última vez (Configuración → Dispositivos).
alter table public.dispositivos add column ultima_sync timestamptz;

-- Fundador separado del plan (riesgo 1 del 35): una licencia multi-local también puede ser de fundador.
alter table public.licencias add column fundador boolean not null default false;
update public.licencias set fundador = true where tipo = 'fundador';

-- Sube un lote de filas de una PC (upsert por licencia, tabla y uid) con versiones nuevas.
-- p_filas: [{ tabla, uid, datos, borrado }]. local_id: el de la PC (solo para las filas de alcance
-- 'dispositivo', que manda la app en p_con_local). Devuelve cuántas guardó.
create or replace function public.sync_subir(p_licencia bigint, p_dispositivo bigint, p_local uuid, p_filas jsonb)
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare n int;
begin
  insert into public.sync_filas as s (licencia_id, tabla, uid, datos, borrado, local_id, dispositivo_id, version, actualizado_en)
  select p_licencia, x->>'tabla', x->>'uid', coalesce(x->'datos', '{}'::jsonb), coalesce((x->>'borrado')::boolean, false),
         case when coalesce((x->>'con_local')::boolean, false) then p_local end, p_dispositivo, nextval('public.sync_version'), now()
    from jsonb_array_elements(p_filas) x
  on conflict (licencia_id, tabla, uid) do update
    set datos = excluded.datos, borrado = excluded.borrado,
        local_id = coalesce(excluded.local_id, s.local_id),
        dispositivo_id = excluded.dispositivo_id, version = excluded.version, actualizado_en = now();
  get diagnostics n = row_count;
  return n;
end;
$$;
revoke all on function public.sync_subir(bigint, bigint, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.sync_subir(bigint, bigint, uuid, jsonb) to service_role;

-- crear_licencia: ahora con fundador aparte del tipo ('completa' o 'multilocal').
drop function if exists public.crear_licencia(text, text, text, int);
create or replace function public.crear_licencia(
  nombre_comercio text,
  telefono text default null,
  tipo text default 'completa',
  meses_soporte int default 1,
  fundador boolean default false
)
returns text
language plpgsql
set search_path = ''
as $$
declare
  v_cliente bigint;
  v_clave text;
  v_tipo text := case when crear_licencia.tipo = 'fundador' then 'completa' else crear_licencia.tipo end;
  v_fundador boolean := crear_licencia.fundador or crear_licencia.tipo = 'fundador';
begin
  insert into public.clientes (nombre_comercio, telefono)
  values (crear_licencia.nombre_comercio, crear_licencia.telefono)
  returning id into v_cliente;

  insert into public.licencias (cliente_id, tipo, fundador, max_equipos, soporte_hasta)
  values (v_cliente, v_tipo, v_fundador, case when v_tipo = 'multilocal' then 4 else 1 end,
          (current_date + make_interval(months => greatest(coalesce(crear_licencia.meses_soporte, 0), 0)))::date)
  returning clave into v_clave;

  insert into public.eventos_licencia (licencia_id, tipo, detalle)
  select id, 'creada', jsonb_build_object('comercio', crear_licencia.nombre_comercio, 'tipo', v_tipo, 'fundador', v_fundador)
    from public.licencias where clave = v_clave;
  return v_clave;
end;
$$;
revoke all on function public.crear_licencia(text, text, text, int, boolean) from public, anon, authenticated;

-- pasar_a_multilocal: conserva si era de fundador.
create or replace function public.pasar_a_multilocal(clave text)
returns int
language plpgsql
set search_path = ''
as $$
declare v_licencia bigint;
begin
  update public.licencias l set tipo = 'multilocal', max_equipos = 4,
         fundador = l.fundador or l.tipo = 'fundador'
   where l.clave = upper(trim(pasar_a_multilocal.clave))
  returning id into v_licencia;
  if v_licencia is null then raise exception 'No existe la licencia %', pasar_a_multilocal.clave; end if;
  insert into public.eventos_licencia (licencia_id, tipo, detalle)
  values (v_licencia, 'pasada_a_multilocal', jsonb_build_object('desde', 'sql_editor'));
  return 4;
end;
$$;
revoke all on function public.pasar_a_multilocal(text) from public, anon, authenticated;
