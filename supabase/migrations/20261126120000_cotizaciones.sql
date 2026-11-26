-- Cotizaciones del dólar e IPC para Finanzas (Real / USD). Son datos públicos: no dependen de
-- la licencia ni del soporte, y no tienen nada del comercio.
-- Las llena y las lee la Edge Function `cotizaciones` (clave de servicio). RLS sin políticas.

-- Dólar por día. casa: 'oficial' | 'mep' | 'blue'. En pesos por dólar (no son montos del comercio).
create table public.cotizaciones (
  fecha  date not null,
  casa   text not null check (casa in ('oficial', 'mep', 'blue')),
  compra numeric(14, 4),
  venta  numeric(14, 4),
  primary key (fecha, casa)
);

-- IPC nacional, nivel general (INDEC, base dic 2016 = 100). mes: 'YYYY-MM'.
create table public.ipc (
  mes    text primary key check (mes ~ '^\d{4}-\d{2}$'),
  indice numeric(14, 4) not null
);

-- Cuándo se actualizó cada fuente: como mucho una vez por día (y un reintento cada 30 min si falló).
create table public.fuentes_publicas (
  fuente         text primary key,
  actualizado_el date,
  intentado_en   timestamptz,
  error          text
);

-- Límite de pedidos por IP.
create table public.pedidos_cotizaciones (
  id        bigint generated always as identity primary key,
  ip        text not null,
  creado_en timestamptz not null default now()
);
create index pedidos_cotizaciones_ip on public.pedidos_cotizaciones (ip, creado_en);

alter table public.cotizaciones         enable row level security;
alter table public.ipc                  enable row level security;
alter table public.fuentes_publicas     enable row level security;
alter table public.pedidos_cotizaciones enable row level security;

revoke all on public.cotizaciones, public.ipc, public.fuentes_publicas, public.pedidos_cotizaciones
  from anon, authenticated;
