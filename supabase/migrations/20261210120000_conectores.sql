-- Conectores de tiendas online (42): Tiendanube y Mercado Libre. Cada comercio conecta su propia
-- cuenta con OAuth. Los tokens viven acá, cifrados (AES-GCM con el secreto MP_TOKEN_KEY); la PC nunca
-- los ve. Solo las Edge Functions (clave de servicio) leen y escriben: RLS sin políticas.

create table if not exists public.conectores_cuentas (
  id                bigint generated always as identity primary key,
  licencia_id       bigint not null references public.licencias,
  tipo              text not null check (tipo in ('tiendanube', 'mercadolibre')),
  -- store_id de Tiendanube o user_id de Mercado Libre (los webhooks llegan con ese dato).
  cuenta_externa    text not null,
  nombre            text,
  url               text,
  access_token_cif  text not null,
  refresh_token_cif text,
  -- Mercado Libre: el access token vence a las 6 h. Tiendanube: no vence (null).
  expires_at        timestamptz,
  scopes            text,
  conectado_en      timestamptz not null default now(),
  actualizado_en    timestamptz not null default now(),
  unique (licencia_id, tipo)
);
create index if not exists conectores_cuentas_externa on public.conectores_cuentas (tipo, cuenta_externa);

-- Lo que llega por webhook (Tiendanube) o notificación (Mercado Libre), ya consultado con el token
-- y normalizado: una fila por orden, producto o cuenta con su ÚLTIMO estado. La PC que procesa el
-- conector la lee por polling (como las transferencias de Mercado Pago) y la confirma con la
-- `version` que leyó: si mientras tanto llegó otra actualización, queda pendiente.
create table if not exists public.conectores_eventos (
  id           bigint generated always as identity primary key,
  licencia_id  bigint not null references public.licencias,
  tipo         text not null check (tipo in ('tiendanube', 'mercadolibre')),
  recurso      text not null check (recurso in ('orden', 'producto', 'cuenta')),
  externo      text not null,
  datos        jsonb not null default '{}'::jsonb,
  version      timestamptz not null default now(),
  procesado_en timestamptz,
  creado_en    timestamptz not null default now(),
  unique (licencia_id, tipo, recurso, externo)
);
create index if not exists conectores_eventos_pendientes on public.conectores_eventos (licencia_id, tipo, version) where procesado_en is null;

alter table public.conectores_cuentas enable row level security;
alter table public.conectores_eventos enable row level security;
revoke all on public.conectores_cuentas, public.conectores_eventos from public, anon, authenticated;
