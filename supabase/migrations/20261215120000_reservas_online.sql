-- Reservas online (reservas.velorasistema.com.ar).
-- La PC de cada local publica lo necesario para mostrar la página y calcular horarios libres:
-- ficha pública del local (en `locales`, compartida con la carta y la app), servicios, profesionales,
-- jornadas de trabajo ya calculadas por día (horario - descansos - ausencias - bloqueos - feriados)
-- y los horarios ocupados por turnos de la PC (sin datos del cliente).
-- Los turnos pedidos por internet quedan en `reservas` y la PC los trae a su Agenda.
-- Nadie lee estas tablas desde el navegador: todo pasa por las funciones reservas-publico y reservas-pc.

create extension if not exists btree_gist with schema extensions;

-- ── Ficha pública del local (reservas, carta y app) ─────────────────────────
alter table public.locales
  add column if not exists slug text,
  add column if not exists nombre_publico text,
  add column if not exists logo_url text,
  add column if not exists portada_url text,
  add column if not exists color text,
  add column if not exists whatsapp text,
  add column if not exists horario_texto text,
  add column if not exists reservas_activas boolean not null default false,
  -- anticipacion_dias, minimo_horas, cancelar_horas, devolver_auto, minutos_pago, cualquiera, franja_min
  add column if not exists reservas_config jsonb not null default '{}'::jsonb,
  add column if not exists publicado_en timestamptz;

create unique index if not exists locales_slug_unico on public.locales (slug) where slug is not null;
alter table public.locales drop constraint if exists locales_slug_formato;
alter table public.locales add constraint locales_slug_formato
  check (slug is null or slug ~ '^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$');
alter table public.locales drop constraint if exists locales_color_formato;
alter table public.locales add constraint locales_color_formato
  check (color is null or color ~ '^#[0-9A-Fa-f]{6}$');

-- ── Lo que publica la PC ────────────────────────────────────────────────────
create table if not exists public.reservas_servicios (
  local_id uuid not null references public.locales(id) on delete cascade,
  uid text not null,
  nombre text not null,
  categoria text,
  descripcion text,
  duracion_min integer not null check (duracion_min between 5 and 720),
  preparacion_min integer not null default 0 check (preparacion_min between 0 and 240),
  precio bigint not null default 0,            -- centavos
  sena_tipo text not null default 'no' check (sena_tipo in ('no', 'pct', 'fijo', 'total')),
  sena_valor numeric not null default 0,       -- pct: porcentaje · fijo: centavos
  popular boolean not null default false,
  orden integer not null default 0,
  primary key (local_id, uid)
);

create table if not exists public.reservas_profesionales (
  local_id uuid not null references public.locales(id) on delete cascade,
  uid text not null,
  nombre text not null,
  rol text,
  foto_url text,
  orden integer not null default 0,
  servicios text[] not null default '{}',      -- uid de los servicios que hace
  primary key (local_id, uid)
);

-- Ventanas de trabajo por día, ya descontados descansos, ausencias, bloqueos y feriados.
create table if not exists public.reservas_jornadas (
  local_id uuid not null references public.locales(id) on delete cascade,
  profesional_uid text not null,
  fecha date not null,
  desde_min integer not null check (desde_min between 0 and 1440),
  hasta_min integer not null check (hasta_min between 0 and 1440),
  check (desde_min < hasta_min)
);
create index if not exists reservas_jornadas_busqueda on public.reservas_jornadas (local_id, fecha, profesional_uid);

-- Horarios ocupados por turnos cargados en la PC (inicio a fin + limpieza). Sin datos del cliente.
create table if not exists public.reservas_ocupado (
  local_id uuid not null references public.locales(id) on delete cascade,
  profesional_uid text not null,
  inicio timestamptz not null,
  fin timestamptz not null,
  check (fin > inicio)
);
create index if not exists reservas_ocupado_busqueda on public.reservas_ocupado (local_id, profesional_uid, inicio);

-- ── Turnos pedidos por internet ─────────────────────────────────────────────
create sequence if not exists public.reservas_cambio_seq;

create table if not exists public.reservas (
  id uuid primary key default gen_random_uuid(),
  local_id uuid not null references public.locales(id) on delete cascade,
  servicio_uid text not null,
  servicio_nombre text not null,
  duracion_min integer not null,
  preparacion_min integer not null default 0,
  precio bigint not null default 0,
  profesional_uid text not null,
  profesional_nombre text not null,
  inicio timestamptz not null,
  fin timestamptz not null,                     -- inicio + duración + limpieza
  cliente_nombre text,
  cliente_whatsapp text,
  nota text,
  estado text not null default 'confirmada'
    check (estado in ('esperando_pago', 'confirmada', 'cancelada', 'vencida', 'atendida', 'no_vino')),
  token_hash text not null unique,              -- sha-256 del link "Mi turno"
  sena_monto bigint not null default 0,
  sena_estado text not null default 'no' check (sena_estado in ('no', 'pendiente', 'pagada', 'devuelta', 'retenida')),
  mp_ref text,                                  -- venta_ref del link en mp_cobros
  mp_payment_id text,
  retiene_hasta timestamptz,                    -- hasta cuándo se guarda el horario esperando el pago
  cancelada_en timestamptz,
  cancelada_por text check (cancelada_por in ('cliente', 'local', 'sistema')),
  reprogramaciones integer not null default 0,
  cita_uid text,                                -- el turno que creó la PC al traerla
  cambio bigint not null default nextval('public.reservas_cambio_seq'),
  ip text,
  creado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now(),
  check (fin > inicio),
  -- Dos turnos activos del mismo profesional no se pueden pisar, aunque lleguen a la vez.
  constraint reservas_sin_superposicion exclude using gist (
    local_id with =, profesional_uid with =, tstzrange(inicio, fin) with &&
  ) where (estado in ('esperando_pago', 'confirmada'))
);
create index if not exists reservas_cambio on public.reservas (local_id, cambio);
create index if not exists reservas_inicio on public.reservas (local_id, inicio);

create or replace function public.reservas_marcar_cambio() returns trigger
language plpgsql set search_path = public as $$
begin
  new.cambio := nextval('public.reservas_cambio_seq');
  new.actualizado_en := now();
  return new;
end $$;

drop trigger if exists reservas_cambio_tg on public.reservas;
create trigger reservas_cambio_tg before update on public.reservas
  for each row execute function public.reservas_marcar_cambio();

-- ── Publicar desde la PC: reemplaza en una sola transacción lo que venga ────
create or replace function public.reservas_publicar(p_local uuid, p_datos jsonb) returns void
language plpgsql set search_path = public as $$
begin
  if p_datos ? 'servicios' then
    delete from reservas_servicios where local_id = p_local;
    insert into reservas_servicios (local_id, uid, nombre, categoria, descripcion, duracion_min, preparacion_min,
                                    precio, sena_tipo, sena_valor, popular, orden)
    select p_local, s->>'uid', s->>'nombre', nullif(s->>'categoria', ''), nullif(s->>'descripcion', ''),
           (s->>'duracion_min')::int, coalesce((s->>'preparacion_min')::int, 0), coalesce((s->>'precio')::bigint, 0),
           coalesce(s->>'sena_tipo', 'no'), coalesce((s->>'sena_valor')::numeric, 0),
           coalesce((s->>'popular')::boolean, false), coalesce((s->>'orden')::int, 0)
    from jsonb_array_elements(p_datos->'servicios') s;
  end if;

  if p_datos ? 'profesionales' then
    delete from reservas_profesionales where local_id = p_local;
    insert into reservas_profesionales (local_id, uid, nombre, rol, foto_url, orden, servicios)
    select p_local, p->>'uid', p->>'nombre', nullif(p->>'rol', ''), nullif(p->>'foto_url', ''),
           coalesce((p->>'orden')::int, 0),
           coalesce(array(select jsonb_array_elements_text(p->'servicios')), '{}')
    from jsonb_array_elements(p_datos->'profesionales') p;
  end if;

  if p_datos ? 'jornadas' then
    delete from reservas_jornadas where local_id = p_local;
    insert into reservas_jornadas (local_id, profesional_uid, fecha, desde_min, hasta_min)
    select p_local, j->>'profesional_uid', (j->>'fecha')::date, (j->>'desde_min')::int, (j->>'hasta_min')::int
    from jsonb_array_elements(p_datos->'jornadas') j;
  end if;

  if p_datos ? 'ocupado' then
    delete from reservas_ocupado where local_id = p_local;
    insert into reservas_ocupado (local_id, profesional_uid, inicio, fin)
    select p_local, o->>'profesional_uid', (o->>'inicio')::timestamptz, (o->>'fin')::timestamptz
    from jsonb_array_elements(p_datos->'ocupado') o;
  end if;
end $$;

-- ── Acceso: solo las funciones (clave de servicio) ──────────────────────────
alter table public.reservas_servicios enable row level security;
alter table public.reservas_profesionales enable row level security;
alter table public.reservas_jornadas enable row level security;
alter table public.reservas_ocupado enable row level security;
alter table public.reservas enable row level security;

revoke all on public.reservas_servicios, public.reservas_profesionales, public.reservas_jornadas,
  public.reservas_ocupado, public.reservas from anon, authenticated;
revoke all on sequence public.reservas_cambio_seq from anon, authenticated;
revoke execute on function public.reservas_publicar(uuid, jsonb) from public, anon, authenticated;
revoke execute on function public.reservas_marcar_cambio() from public, anon, authenticated;

-- ── Imágenes públicas de los locales (logo, portada, equipo; luego platos de la carta) ──
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('locales-publico', 'locales-publico', true, 2097152, array['image/webp', 'image/jpeg', 'image/png'])
on conflict (id) do update set public = true, file_size_limit = 2097152,
  allowed_mime_types = array['image/webp', 'image/jpeg', 'image/png'];
