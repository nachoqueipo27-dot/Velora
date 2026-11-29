-- Multi-local (3 de 4, desde 3.8.0): Mercado Pago con varias cajas. Solo tablas y columnas nuevas:
-- con licencia de 1 PC se sigue usando la sucursal y la caja de mp_cuentas, como siempre.
--  - Una sucursal de Mercado Pago por local (con la dirección del local) y una caja (POS) por PC.
--    La primera PC conserva la sucursal y la caja que ya tenía la cuenta (se adoptan acá).
--  - Cada QR guarda la caja que lo creó: el cierre de cada caja muestra solo lo suyo.
--  - Esperas de transferencia: cuando una caja abre "Esperando transferencia" queda registrada con
--    el monto; mp-reclamar asigna el pago a la espera abierta más antigua con el mismo monto exacto.
--    Vencen a los 10 minutos o al cancelar.
-- Todo se lee y se escribe desde las Edge Functions (clave de servicio). RLS sin políticas.

create table if not exists public.mp_sucursales (
  id          bigint generated always as identity primary key,
  licencia_id bigint not null references public.licencias,
  local_id    uuid not null unique references public.locales,
  store_id    text not null,
  external_id text not null,
  creado      timestamptz not null default now()
);
create index if not exists mp_sucursales_licencia on public.mp_sucursales (licencia_id);

create table if not exists public.mp_cajas (
  id              bigint generated always as identity primary key,
  licencia_id     bigint not null references public.licencias,
  dispositivo_id  bigint not null unique references public.dispositivos,
  local_id        uuid references public.locales,
  pos_id          text not null,
  external_pos_id text not null unique,
  creado          timestamptz not null default now()
);
create index if not exists mp_cajas_licencia on public.mp_cajas (licencia_id);

alter table public.mp_cobros add column if not exists dispositivo_id bigint references public.dispositivos;

create table if not exists public.mp_esperas (
  id             bigint generated always as identity primary key,
  licencia_id    bigint not null references public.licencias,
  dispositivo_id bigint not null references public.dispositivos,
  monto          bigint not null,                 -- centavos
  inicio         timestamptz not null default now(),
  vence          timestamptz not null,
  estado         text not null default 'abierta' check (estado in ('abierta', 'asignada', 'cancelada')),
  payment_id     text,
  cerrado        timestamptz
);
create index if not exists mp_esperas_abiertas on public.mp_esperas (licencia_id, monto) where estado = 'abierta';

alter table public.mp_sucursales enable row level security;
alter table public.mp_cajas      enable row level security;
alter table public.mp_esperas    enable row level security;
revoke all on public.mp_sucursales from anon, authenticated;
revoke all on public.mp_cajas      from anon, authenticated;
revoke all on public.mp_esperas    from anon, authenticated;
