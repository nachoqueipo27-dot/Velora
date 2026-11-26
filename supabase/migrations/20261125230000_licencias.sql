-- Licencias de Velora.
-- Supabase guarda SOLO licencias, equipos y pagos de soporte: los datos del comercio nunca salen de la PC.
-- Nadie entra con la clave pública: RLS activado y sin políticas. Las Edge Functions usan la clave
-- de servicio, e Ignacio administra desde el SQL Editor con las funciones de abajo.

create extension if not exists pgcrypto with schema extensions;

-- ── Clave de licencia: VLRA-XXXX-XXXX-XXXX ─────────────────────────────────────
-- 32 caracteres posibles (letras y números sin 0, O, 1 ni I): un byte % 32 no tiene sesgo.
create or replace function public.generar_clave_licencia()
returns text
language plpgsql
volatile
set search_path = ''
as $$
declare
  alfabeto constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  azar bytea := extensions.gen_random_bytes(12);
  clave text := 'VLRA';
begin
  for i in 0..11 loop
    if i % 4 = 0 then clave := clave || '-'; end if;
    clave := clave || substr(alfabeto, (get_byte(azar, i) % 32) + 1, 1);
  end loop;
  return clave;
end;
$$;

-- ── Tablas ────────────────────────────────────────────────────────────────────
create table public.clientes (
  id              bigint generated always as identity primary key,
  nombre_comercio text not null,
  contacto        text,
  telefono        text,
  email           text,
  cuit            text,
  notas           text,
  creado_en       timestamptz default now()
);

create table public.licencias (
  id            bigint generated always as identity primary key,
  clave         text unique not null default public.generar_clave_licencia(),
  cliente_id    bigint references public.clientes,
  estado        text not null default 'activa' check (estado in ('activa', 'suspendida', 'revocada')),
  tipo          text default 'completa' check (tipo in ('completa', 'fundador')),
  precio_pagado integer, -- centavos, como en la app
  max_equipos   int default 1,
  soporte_hasta date,
  notas         text,
  creada_en     timestamptz default now()
);

create table public.dispositivos (
  id              bigint generated always as identity primary key,
  licencia_id     bigint references public.licencias,
  id_equipo       text not null,
  nombre_equipo   text,
  sistema         text,
  version_app     text,
  activado_en     timestamptz default now(),
  ultimo_contacto timestamptz,
  desvinculado_en timestamptz
);
-- Un mismo equipo no puede estar vinculado dos veces a la misma licencia.
create unique index dispositivos_equipo_vinculado
  on public.dispositivos (licencia_id, id_equipo)
  where desvinculado_en is null;

create table public.pagos_soporte (
  id          bigint generated always as identity primary key,
  licencia_id bigint references public.licencias,
  monto       integer not null, -- centavos, como en la app
  meses       int not null default 1 check (meses > 0),
  fecha       date default current_date,
  medio       text default 'transferencia',
  nota        text
);

create table public.eventos_licencia (
  id          bigint generated always as identity primary key,
  licencia_id bigint,
  tipo        text,
  detalle     jsonb,
  ip          text,
  creado_en   timestamptz default now()
);
-- Para el límite de intentos fallidos por IP.
create index eventos_licencia_ip on public.eventos_licencia (ip, creado_en);

create table public.config_publica (
  clave text primary key,
  valor text
);
insert into public.config_publica (clave, valor) values
  ('alias_pago', ''),
  ('titular_pago', ''),
  ('whatsapp_soporte', '');

-- ── Pago de soporte: extiende soporte_hasta ────────────────────────────────────
-- Desde el mayor entre hoy y el soporte_hasta actual: pagar adelantado suma meses; pagar
-- atrasado empieza a contar desde hoy.
create or replace function public.extender_soporte()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  update public.licencias
     set soporte_hasta = (greatest(current_date, coalesce(soporte_hasta, current_date))
                          + make_interval(months => new.meses))::date
   where id = new.licencia_id;
  return new;
end;
$$;

create trigger pagos_soporte_extender
  after insert on public.pagos_soporte
  for each row execute function public.extender_soporte();

-- ── Funciones para administrar desde el SQL Editor ─────────────────────────────

-- Crea el cliente y su licencia. Devuelve la clave para mandarle al comercio.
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

  insert into public.licencias (cliente_id, tipo, soporte_hasta)
  values (v_cliente, crear_licencia.tipo,
          (current_date + make_interval(months => greatest(coalesce(crear_licencia.meses_soporte, 0), 0)))::date)
  returning clave into v_clave;

  insert into public.eventos_licencia (licencia_id, tipo, detalle)
  select id, 'creada', jsonb_build_object('comercio', crear_licencia.nombre_comercio)
    from public.licencias where clave = v_clave;
  return v_clave;
end;
$$;

-- Registra un pago de soporte. El monto va en PESOS (ej. 10000); se guarda en centavos.
-- Devuelve hasta cuándo queda el soporte al día.
create or replace function public.registrar_pago(clave text, monto_pesos numeric, meses int default 1)
returns date
language plpgsql
set search_path = ''
as $$
declare
  v_licencia bigint;
  v_hasta date;
begin
  select id into v_licencia from public.licencias l where l.clave = upper(trim(registrar_pago.clave));
  if v_licencia is null then raise exception 'No existe la licencia %', registrar_pago.clave; end if;

  insert into public.pagos_soporte (licencia_id, monto, meses)
  values (v_licencia, round(registrar_pago.monto_pesos * 100)::integer, registrar_pago.meses);

  select soporte_hasta into v_hasta from public.licencias where id = v_licencia;
  insert into public.eventos_licencia (licencia_id, tipo, detalle)
  values (v_licencia, 'pago', jsonb_build_object('monto_pesos', registrar_pago.monto_pesos, 'meses', registrar_pago.meses, 'soporte_hasta', v_hasta));
  return v_hasta;
end;
$$;

-- Libera el equipo vinculado (cuando el cliente cambia de PC y no pudo hacerlo desde Velora).
-- Devuelve cuántos equipos se liberaron.
create or replace function public.desvincular_equipo(clave text)
returns int
language plpgsql
set search_path = ''
as $$
declare
  v_licencia bigint;
  v_n int;
begin
  select id into v_licencia from public.licencias l where l.clave = upper(trim(desvincular_equipo.clave));
  if v_licencia is null then raise exception 'No existe la licencia %', desvincular_equipo.clave; end if;

  update public.dispositivos set desvinculado_en = now()
   where licencia_id = v_licencia and desvinculado_en is null;
  get diagnostics v_n = row_count;

  insert into public.eventos_licencia (licencia_id, tipo, detalle)
  values (v_licencia, 'desvinculacion', jsonb_build_object('desde', 'sql_editor', 'equipos', v_n));
  return v_n;
end;
$$;

-- Todas las licencias con su equipo activo: select * from estado_licencias();
create or replace function public.estado_licencias()
returns table (
  comercio text,
  telefono text,
  clave text,
  estado text,
  tipo text,
  soporte_hasta date,
  soporte_al_dia boolean,
  equipo text,
  version_app text,
  ultimo_contacto timestamptz
)
language sql
stable
set search_path = ''
as $$
  select c.nombre_comercio, c.telefono, l.clave, l.estado, l.tipo, l.soporte_hasta,
         coalesce(l.soporte_hasta >= current_date, false),
         d.nombre_equipo, d.version_app, d.ultimo_contacto
    from public.licencias l
    left join public.clientes c on c.id = l.cliente_id
    left join lateral (
      select x.nombre_equipo, x.version_app, coalesce(x.ultimo_contacto, x.activado_en) as ultimo_contacto
        from public.dispositivos x
       where x.licencia_id = l.id and x.desvinculado_en is null
       order by x.activado_en desc
       limit 1
    ) d on true
   order by c.nombre_comercio;
$$;

-- ── Seguridad ─────────────────────────────────────────────────────────────────
alter table public.clientes         enable row level security;
alter table public.licencias        enable row level security;
alter table public.dispositivos     enable row level security;
alter table public.pagos_soporte    enable row level security;
alter table public.eventos_licencia enable row level security;
alter table public.config_publica   enable row level security;

-- Además de RLS sin políticas, la clave pública no tiene ningún permiso sobre estas tablas
-- ni puede llamar a las funciones por la API (sin esto, Supabase las expone por /rpc).
revoke all on public.clientes, public.licencias, public.dispositivos, public.pagos_soporte,
              public.eventos_licencia, public.config_publica
  from anon, authenticated;
revoke all on function public.generar_clave_licencia() from public, anon, authenticated;
revoke all on function public.extender_soporte() from public, anon, authenticated;
revoke all on function public.crear_licencia(text, text, text, int) from public, anon, authenticated;
revoke all on function public.registrar_pago(text, numeric, int) from public, anon, authenticated;
revoke all on function public.desvincular_equipo(text) from public, anon, authenticated;
revoke all on function public.estado_licencias() from public, anon, authenticated;
-- La clave por defecto de licencias.clave usa generar_clave_licencia: las Edge Functions
-- (service_role) no insertan licencias, pero se deja ejecutable para ellas por si acaso.
grant execute on function public.generar_clave_licencia() to service_role;
