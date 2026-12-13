-- Estado del servicio para el sitio web (velorasistema.com.ar/estado).
-- La función estado-servicio revisa cada 5 minutos sincronización, licencias y actualizaciones,
-- guarda el resultado acá y abre o cierra incidentes sola. Las tablas no se leen desde afuera:
-- el sitio solo ve el resumen que arma la función.

create table if not exists public.estado_chequeos (
  id bigint generated always as identity primary key,
  servicio text not null check (servicio in ('sincronizacion', 'licencias', 'actualizaciones')),
  estado text not null check (estado in ('operativo', 'lento', 'caido')),
  ms integer,
  creado_en timestamptz not null default now()
);
create index if not exists estado_chequeos_creado_en_idx on public.estado_chequeos (creado_en desc);
alter table public.estado_chequeos enable row level security;

create table if not exists public.estado_incidentes (
  id bigint generated always as identity primary key,
  servicio text not null check (servicio in ('sincronizacion', 'licencias', 'actualizaciones')),
  estado text not null check (estado in ('lento', 'caido')),
  desde timestamptz not null default now(),
  hasta timestamptz
);
create index if not exists estado_incidentes_abiertos_idx on public.estado_incidentes (servicio) where hasta is null;
alter table public.estado_incidentes enable row level security;

-- Resumen por día (hora de Buenos Aires) para las barras de 90 días. Solo la usa la función.
create or replace function public.estado_historial(dias integer default 90)
returns table (servicio text, dia date, chequeos bigint, caidos bigint, lentos bigint)
language sql
stable
security definer
set search_path = public
as $$
  select c.servicio,
         (c.creado_en at time zone 'America/Argentina/Buenos_Aires')::date as dia,
         count(*),
         count(*) filter (where c.estado = 'caido'),
         count(*) filter (where c.estado = 'lento')
  from public.estado_chequeos c
  where c.creado_en > now() - make_interval(days => least(greatest(coalesce(dias, 90), 1), 120))
  group by 1, 2;
$$;
revoke all on function public.estado_historial(integer) from public, anon, authenticated;
grant execute on function public.estado_historial(integer) to service_role;

-- Chequeo automático cada 5 minutos.
create extension if not exists pg_cron;
create extension if not exists pg_net;
select cron.unschedule('estado-servicio') where exists (select 1 from cron.job where jobname = 'estado-servicio');
select cron.schedule(
  'estado-servicio',
  '*/5 * * * *',
  $cron$
    select net.http_post(
      url := 'https://bxciuggdwtzogzscrfyf.supabase.co/functions/v1/estado-servicio',
      body := '{"chequear": true}'::jsonb,
      headers := '{"Content-Type": "application/json"}'::jsonb,
      timeout_milliseconds := 30000
    );
  $cron$
);
