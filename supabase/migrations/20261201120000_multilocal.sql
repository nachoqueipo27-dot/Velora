-- Multi-local (1 de 4, desde 3.6.0): licencia para hasta 4 PCs, locales y presencia de cada PC.
-- Todavía no se sincronizan ventas ni stock. Del usuario de cada PC se guarda solo nombre y rol
-- (nunca DNI ni PIN), y de las ventas solo la cantidad y el total del día (para la tarjeta).
-- Todo se lee y se escribe desde las Edge Functions (clave de servicio). RLS sin políticas.

-- ── Plan multi-local ──────────────────────────────────────────────────────────
alter table public.licencias drop constraint licencias_tipo_check;
alter table public.licencias add constraint licencias_tipo_check check (tipo in ('completa', 'fundador', 'multilocal'));

-- ── Locales ───────────────────────────────────────────────────────────────────
create table public.locales (
  id           uuid primary key default gen_random_uuid(),
  licencia_id  bigint not null references public.licencias,
  nombre       text not null check (char_length(nombre) between 1 and 60),
  direccion    text,
  creado_en    timestamptz not null default now(),
  archivado_en timestamptz
);
create index locales_licencia on public.locales (licencia_id);

-- ── Dispositivos: local, alias y presencia ────────────────────────────────────
alter table public.dispositivos
  add column local_id           uuid references public.locales,
  add column alias              text,
  add column usuario_actual     text,
  add column rol_actual         text,
  add column sesion_desde       timestamptz,
  add column ultimo_usuario     text,
  add column ultimo_rol         text,
  add column ultima_actividad   timestamptz,
  add column ventas_hoy         integer,
  add column total_hoy_centavos bigint;

alter table public.locales enable row level security;
revoke all on public.locales from anon, authenticated;

-- ── Administración (SQL Editor) ───────────────────────────────────────────────

-- crear_licencia: igual que antes; con tipo 'multilocal' la licencia admite 4 PCs.
create or replace function public.crear_licencia(
  nombre_comercio text,
  telefono text default null,
  tipo text default 'completa',
  meses_soporte int default 1
)
returns text
language plpgsql
set search_path = ''
as $$
declare
  v_cliente bigint;
  v_clave text;
begin
  insert into public.clientes (nombre_comercio, telefono)
  values (crear_licencia.nombre_comercio, crear_licencia.telefono)
  returning id into v_cliente;

  insert into public.licencias (cliente_id, tipo, max_equipos, soporte_hasta)
  values (v_cliente, crear_licencia.tipo, case when crear_licencia.tipo = 'multilocal' then 4 else 1 end,
          (current_date + make_interval(months => greatest(coalesce(crear_licencia.meses_soporte, 0), 0)))::date)
  returning clave into v_clave;

  insert into public.eventos_licencia (licencia_id, tipo, detalle)
  select id, 'creada', jsonb_build_object('comercio', crear_licencia.nombre_comercio, 'tipo', crear_licencia.tipo)
    from public.licencias where clave = v_clave;
  return v_clave;
end;
$$;

-- Pasa una licencia de 1 PC a multi-local (4 PCs) sin reactivar. La PC que ya estaba sigue igual
-- y se entera en su próxima validación (o con «Revisar mi plan» en Configuración → Dispositivos).
create or replace function public.pasar_a_multilocal(clave text)
returns int
language plpgsql
set search_path = ''
as $$
declare v_licencia bigint;
begin
  update public.licencias l set tipo = 'multilocal', max_equipos = 4
   where l.clave = upper(trim(pasar_a_multilocal.clave))
  returning id into v_licencia;
  if v_licencia is null then raise exception 'No existe la licencia %', pasar_a_multilocal.clave; end if;
  insert into public.eventos_licencia (licencia_id, tipo, detalle)
  values (v_licencia, 'pasada_a_multilocal', jsonb_build_object('desde', 'sql_editor'));
  return 4;
end;
$$;

-- Dispositivos y locales de una licencia: select * from dispositivos_licencia('VLRA-XXXX-XXXX-XXXX');
create or replace function public.dispositivos_licencia(clave text)
returns table (
  local text,
  pc text,
  id_equipo text,
  en_linea boolean,
  usuario text,
  ultimo_contacto timestamptz,
  version_app text,
  activado_en timestamptz,
  desvinculado_en timestamptz
)
language sql
stable
set search_path = ''
as $$
  select coalesce(lo.nombre, '(sin local)'), coalesce(d.alias, d.nombre_equipo), d.id_equipo,
         coalesce(d.ultimo_contacto > now() - interval '2 minutes', false),
         coalesce(d.usuario_actual || ' (' || d.rol_actual || ')', d.ultimo_usuario),
         d.ultimo_contacto, d.version_app, d.activado_en, d.desvinculado_en
    from public.dispositivos d
    join public.licencias l on l.id = d.licencia_id
    left join public.locales lo on lo.id = d.local_id
   where l.clave = upper(trim(dispositivos_licencia.clave))
   order by d.desvinculado_en nulls first, lo.nombre, d.activado_en;
$$;

revoke all on function public.crear_licencia(text, text, text, int) from public, anon, authenticated;
revoke all on function public.pasar_a_multilocal(text) from public, anon, authenticated;
revoke all on function public.dispositivos_licencia(text) from public, anon, authenticated;
