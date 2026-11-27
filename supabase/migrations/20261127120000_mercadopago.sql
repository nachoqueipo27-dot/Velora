-- Mercado Pago (desde 3.0.0). Cada comercio conecta su propia cuenta con OAuth. Velora nunca
-- toca el dinero: solo crea órdenes QR, consulta pagos y pide reintegros con el token del
-- comercio. Los tokens viven acá, cifrados (AES-GCM con el secreto MP_TOKEN_KEY); la PC nunca
-- los ve. Solo las Edge Functions (clave de servicio) leen y escriben: RLS sin políticas.

create table public.mp_cuentas (
  id                bigint generated always as identity primary key,
  licencia_id       bigint not null unique references public.licencias,
  mp_user_id        text not null,
  nickname          text,
  email             text,
  access_token_cif  text not null,
  refresh_token_cif text,
  expires_at        timestamptz,
  store_id          text,
  pos_id            text,
  external_pos_id   text,
  -- Alias para transferir (si Mercado Pago no lo informa, lo escribe el dueño en Velora).
  alias             text,
  conectado_en      timestamptz not null default now(),
  actualizado_en    timestamptz not null default now()
);
create index mp_cuentas_user on public.mp_cuentas (mp_user_id);

-- Cobros con QR (una fila por orden) y transferencias reclamadas por una venta. payment_id es
-- único: una transferencia (o un pago) se usa una sola vez.
create table public.mp_cobros (
  id                bigint generated always as identity primary key,
  licencia_id       bigint not null references public.licencias,
  tipo              text not null check (tipo in ('qr', 'transferencia')),
  order_id          text unique,
  payment_id        text unique,
  monto             bigint not null,           -- centavos, como en la app
  estado            text not null,             -- created | processed | canceled | expired | refunded | failed | reclamado
  estado_detalle    text,
  venta_ref         text,
  payer_name        text,
  comision          bigint,                    -- centavos, la que informa Mercado Pago
  operation_type    text,
  payment_method_id text,
  reintegrado       bigint not null default 0, -- centavos devueltos
  creado            timestamptz not null default now(),
  aprobado          timestamptz,
  actualizado       timestamptz not null default now()
);
create index mp_cobros_licencia on public.mp_cobros (licencia_id, creado);

-- Webhooks tal como llegan (para auditar y medir la latencia).
create table public.mp_eventos (
  id          bigint generated always as identity primary key,
  recibido_en timestamptz not null default now(),
  tipo        text,
  accion      text,
  data_id     text,
  mp_user_id  text,
  firma_ok    boolean not null default false,
  cuerpo      jsonb
);
create index mp_eventos_data on public.mp_eventos (data_id);

alter table public.mp_cuentas enable row level security;
alter table public.mp_cobros  enable row level security;
alter table public.mp_eventos enable row level security;
revoke all on public.mp_cuentas, public.mp_cobros, public.mp_eventos from anon, authenticated;
