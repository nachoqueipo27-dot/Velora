-- Aplicada en Supabase el 13/12/2026 con autorización de Ignacio (catálogo online, mayorista y pedidos).
-- Catálogo online y Catálogo mayorista (catalogo.velorasistema.com.ar). Parte 1 de 2 (la carta va aparte).
-- Igual que reservas: la PC publica una copia de lo necesario y los pedidos quedan en la nube hasta
-- que la PC los trae. Nadie lee estas tablas desde el navegador: todo pasa por catalogo-publico y catalogo-pc.
-- Aplicada desde el chat de planificación con autorización de Ignacio (13/12/2026).

-- ── Configuración de cada parte, en la ficha del local ──────────────────────
alter table public.locales
  add column if not exists catalogo_activo boolean not null default false,
  add column if not exists catalogo_config jsonb not null default '{}'::jsonb,
  add column if not exists catalogo_portada_url text,
  add column if not exists mayorista_activo boolean not null default false,
  add column if not exists mayorista_config jsonb not null default '{}'::jsonb,
  add column if not exists carta_activa boolean not null default false,
  add column if not exists carta_config jsonb not null default '{}'::jsonb,
  add column if not exists carta_portada_url text;

-- ── Lo que publica la PC ────────────────────────────────────────────────────
create table if not exists public.online_categorias (
  local_id uuid not null references public.locales(id) on delete cascade,
  uid text not null,
  nombre text not null,
  nombre_en text,
  orden integer not null default 0,
  en_catalogo boolean not null default true,
  en_carta boolean not null default false,
  horario jsonb,                                   -- carta por horario: [{dias:[1..7], desde:'HH:MM', hasta:'HH:MM'}]
  primary key (local_id, uid)
);

create table if not exists public.online_productos (
  local_id uuid not null references public.locales(id) on delete cascade,
  uid text not null,
  nombre text not null,
  nombre_en text,
  descripcion text,
  descripcion_en text,
  categoria_uid text,
  precio bigint not null default 0,                -- centavos
  precio_antes bigint,                             -- precio tachado (oferta)
  fotos text[] not null default '{}',
  etiquetas text[] not null default '{}',          -- sin_tacc, veggie, sin_lactosa…
  destacado integer,                               -- orden en el carrusel (null = no)
  sector text,                                     -- cocina | barra (carta)
  stock numeric,                                   -- null = no controla stock
  stock_otros jsonb,                               -- [{local:'Centro', cantidad: 3}]
  en_catalogo boolean not null default true,
  en_carta boolean not null default false,
  vendidos integer not null default 0,             -- últimos 30 días (para "más vendidos")
  alta timestamptz,                                -- para "más nuevos"
  codigo_barras text,
  unidad text,
  grupos text[] not null default '{}',             -- grupos de modificadores (carta)
  orden integer not null default 0,
  primary key (local_id, uid)
);
create index if not exists online_productos_cat on public.online_productos (local_id, categoria_uid);

create table if not exists public.online_variantes (
  local_id uuid not null references public.locales(id) on delete cascade,
  uid text not null,
  producto_uid text not null,
  grupo text,                                      -- Talle, Color, Medida
  nombre text not null,
  precio bigint,                                   -- null = el del producto
  stock numeric,
  orden integer not null default 0,
  primary key (local_id, uid)
);
create index if not exists online_variantes_prod on public.online_variantes (local_id, producto_uid);

create table if not exists public.online_promos (
  local_id uuid not null references public.locales(id) on delete cascade,
  uid text not null,
  nombre text not null,
  tipo text not null check (tipo in ('nxm', 'pct', 'precio_cantidad', 'combo')),
  datos jsonb not null default '{}'::jsonb,        -- nxm {lleva,paga} · pct {pct} · precio_cantidad {desde,precio} · combo {items:[{uid,cantidad}],precio}
  productos text[] not null default '{}',          -- a qué productos aplica (vacío + categorías vacío = a todo)
  categorias text[] not null default '{}',
  desde date,
  hasta date,
  en_mayorista boolean not null default false,
  primary key (local_id, uid)
);

create table if not exists public.online_cupones (
  local_id uuid not null references public.locales(id) on delete cascade,
  codigo text not null,                            -- en mayúsculas
  tipo text not null check (tipo in ('pct', 'monto', 'envio')),
  valor numeric not null default 0,                -- pct: porcentaje · monto: centavos
  minimo bigint not null default 0,
  usos_max integer,
  vence date,
  primary key (local_id, codigo)
);

create table if not exists public.online_listas (
  local_id uuid not null references public.locales(id) on delete cascade,
  uid text not null,
  nombre text not null,
  solo_estos boolean not null default false,       -- el cliente ve solo los productos de la lista
  primary key (local_id, uid)
);

create table if not exists public.online_listas_precios (
  local_id uuid not null references public.locales(id) on delete cascade,
  lista_uid text not null,
  producto_uid text not null,
  precio bigint not null,
  primary key (local_id, lista_uid, producto_uid)
);

-- ── Mayoristas ──────────────────────────────────────────────────────────────
create table if not exists public.mayoristas (
  id uuid primary key default gen_random_uuid(),
  local_id uuid not null references public.locales(id) on delete cascade,
  cliente_uid text,                                -- el cliente de Velora
  cuit text not null,                              -- solo números
  razon_social text not null,
  contacto_nombre text,
  whatsapp text,
  email text,
  lista_uid text,
  minimo_tipo text check (minimo_tipo in ('monto', 'unidades')),
  minimo_valor numeric,
  clave_hash text,                                 -- bcrypt; la clave se ve una sola vez
  clave_creada_en timestamptz,
  ultimo_ingreso timestamptz,
  fallos integer not null default 0,
  bloqueado_hasta timestamptz,
  activo boolean not null default true,
  creado_en timestamptz not null default now(),
  unique (local_id, cuit)
);

create table if not exists public.mayorista_sesiones (
  token_hash text primary key,
  mayorista_id uuid not null references public.mayoristas(id) on delete cascade,
  vence timestamptz not null,
  creado_en timestamptz not null default now()
);

-- ── Pedidos ─────────────────────────────────────────────────────────────────
create sequence if not exists public.pedidos_cambio_seq;

create table if not exists public.pedidos_online (
  id uuid primary key default gen_random_uuid(),
  local_id uuid not null references public.locales(id) on delete cascade,
  numero integer not null,
  canal text not null check (canal in ('catalogo', 'mayorista', 'whatsapp', 'carta_llevar')),
  estado text not null default 'nuevo'
    check (estado in ('esperando_pago', 'nuevo', 'en_preparacion', 'listo', 'entregado', 'cancelado')),
  mayorista_id uuid references public.mayoristas(id) on delete set null,
  cliente_nombre text,
  cliente_whatsapp text,
  cliente_email text,
  cliente_doc text,
  entrega text not null default 'retiro' check (entrega in ('retiro', 'envio', 'flete')),
  zona text,
  direccion text,
  pago text check (pago in ('mp', 'transferencia', 'al_retirar')),
  pago_estado text not null default 'pendiente' check (pago_estado in ('pendiente', 'informado', 'pagado', 'rechazado', 'devuelto')),
  comprobante_path text,
  cupon text,
  subtotal bigint not null default 0,
  descuento bigint not null default 0,
  envio bigint not null default 0,
  iva bigint not null default 0,
  total bigint not null default 0,
  promos jsonb not null default '[]'::jsonb,
  observaciones text,
  token_hash text not null unique,
  reserva_hasta timestamptz,
  retiene_hasta timestamptz,                       -- esperando el pago con Mercado Pago
  mp_ref text,
  mp_payment_id text,
  venta_uid text,                                  -- la venta que creó la PC
  motivo text,                                     -- de la cancelación
  cambio bigint not null default nextval('public.pedidos_cambio_seq'),
  ip text,
  creado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now(),
  unique (local_id, numero)
);
create index if not exists pedidos_online_cambio on public.pedidos_online (local_id, cambio);
create index if not exists pedidos_online_ip on public.pedidos_online (ip, creado_en);

create table if not exists public.pedidos_online_items (
  id bigint generated always as identity primary key,
  pedido_id uuid not null references public.pedidos_online(id) on delete cascade,
  producto_uid text not null,
  variante_uid text,
  nombre text not null,
  variante text,
  cantidad numeric not null check (cantidad > 0),
  precio bigint not null,
  total bigint not null,
  promo text
);
create index if not exists pedidos_online_items_pedido on public.pedidos_online_items (pedido_id);

create or replace function public.pedidos_marcar_cambio() returns trigger
language plpgsql set search_path = public as $$
begin
  new.cambio := nextval('public.pedidos_cambio_seq');
  new.actualizado_en := now();
  return new;
end $$;
drop trigger if exists pedidos_cambio_tg on public.pedidos_online;
create trigger pedidos_cambio_tg before update on public.pedidos_online
  for each row execute function public.pedidos_marcar_cambio();

-- Crea el pedido con su número correlativo por local, en una sola transacción.
create or replace function public.pedido_crear(p_pedido jsonb, p_items jsonb) returns table (id uuid, numero integer)
language plpgsql set search_path = public as $$
declare
  v_local uuid := (p_pedido->>'local_id')::uuid;
  v_num integer;
  v_id uuid;
begin
  perform pg_advisory_xact_lock(hashtext('pedido-' || v_local::text));
  select coalesce(max(p.numero), 0) + 1 into v_num from pedidos_online p where p.local_id = v_local;
  insert into pedidos_online (local_id, numero, canal, estado, mayorista_id, cliente_nombre, cliente_whatsapp, cliente_email,
    cliente_doc, entrega, zona, direccion, pago, cupon, subtotal, descuento, envio, iva, total, promos, observaciones,
    token_hash, reserva_hasta, retiene_hasta, ip)
  values (v_local, v_num, p_pedido->>'canal', coalesce(p_pedido->>'estado', 'nuevo'), nullif(p_pedido->>'mayorista_id', '')::uuid,
    p_pedido->>'cliente_nombre', p_pedido->>'cliente_whatsapp', p_pedido->>'cliente_email', p_pedido->>'cliente_doc',
    coalesce(p_pedido->>'entrega', 'retiro'), p_pedido->>'zona', p_pedido->>'direccion', p_pedido->>'pago', p_pedido->>'cupon',
    (p_pedido->>'subtotal')::bigint, (p_pedido->>'descuento')::bigint, (p_pedido->>'envio')::bigint, (p_pedido->>'iva')::bigint,
    (p_pedido->>'total')::bigint, coalesce(p_pedido->'promos', '[]'::jsonb), p_pedido->>'observaciones', p_pedido->>'token_hash',
    (p_pedido->>'reserva_hasta')::timestamptz, (p_pedido->>'retiene_hasta')::timestamptz, p_pedido->>'ip')
  returning pedidos_online.id into v_id;
  insert into pedidos_online_items (pedido_id, producto_uid, variante_uid, nombre, variante, cantidad, precio, total, promo)
  select v_id, i->>'producto_uid', nullif(i->>'variante_uid', ''), i->>'nombre', nullif(i->>'variante', ''),
         (i->>'cantidad')::numeric, (i->>'precio')::bigint, (i->>'total')::bigint, nullif(i->>'promo', '')
  from jsonb_array_elements(p_items) i;
  return query select v_id, v_num;
end $$;

-- ── Avisame y estadísticas ──────────────────────────────────────────────────
create table if not exists public.avisame (
  id bigint generated always as identity primary key,
  local_id uuid not null references public.locales(id) on delete cascade,
  producto_uid text not null,
  variante_uid text,
  contacto text not null,                          -- WhatsApp (solo números) o email
  creado_en timestamptz not null default now(),
  avisado_en timestamptz,
  unique (local_id, producto_uid, contacto)
);

create table if not exists public.online_estadisticas (
  local_id uuid not null references public.locales(id) on delete cascade,
  fecha date not null,
  tipo text not null,                              -- visita, vista, busqueda_sin_resultado, sin_stock, pedido
  ref text not null default '',
  cantidad integer not null default 0,
  primary key (local_id, fecha, tipo, ref)
);

create or replace function public.online_sumar(p_local uuid, p_tipo text, p_ref text default '') returns void
language sql set search_path = public as $$
  insert into online_estadisticas (local_id, fecha, tipo, ref, cantidad)
  values (p_local, (now() at time zone 'America/Argentina/Buenos_Aires')::date, p_tipo, left(coalesce(p_ref, ''), 80), 1)
  on conflict (local_id, fecha, tipo, ref) do update set cantidad = online_estadisticas.cantidad + 1;
$$;

-- ── Publicar desde la PC: reemplaza en una transacción lo que venga ─────────
create or replace function public.online_publicar(p_local uuid, p_datos jsonb) returns void
language plpgsql set search_path = public as $$
begin
  if p_datos ? 'categorias' then
    delete from online_categorias where local_id = p_local;
    insert into online_categorias (local_id, uid, nombre, nombre_en, orden, en_catalogo, en_carta, horario)
    select p_local, c->>'uid', c->>'nombre', nullif(c->>'nombre_en', ''), coalesce((c->>'orden')::int, 0),
           coalesce((c->>'en_catalogo')::boolean, true), coalesce((c->>'en_carta')::boolean, false), c->'horario'
    from jsonb_array_elements(p_datos->'categorias') c;
  end if;
  if p_datos ? 'productos' then
    delete from online_productos where local_id = p_local;
    insert into online_productos (local_id, uid, nombre, nombre_en, descripcion, descripcion_en, categoria_uid, precio, precio_antes,
      fotos, etiquetas, destacado, sector, stock, stock_otros, en_catalogo, en_carta, vendidos, alta, codigo_barras, unidad, grupos, orden)
    select p_local, x->>'uid', x->>'nombre', nullif(x->>'nombre_en', ''), nullif(x->>'descripcion', ''), nullif(x->>'descripcion_en', ''),
           nullif(x->>'categoria_uid', ''), coalesce((x->>'precio')::bigint, 0), (x->>'precio_antes')::bigint,
           coalesce(array(select jsonb_array_elements_text(x->'fotos')), '{}'),
           coalesce(array(select jsonb_array_elements_text(x->'etiquetas')), '{}'),
           (x->>'destacado')::int, nullif(x->>'sector', ''), (x->>'stock')::numeric, x->'stock_otros',
           coalesce((x->>'en_catalogo')::boolean, true), coalesce((x->>'en_carta')::boolean, false),
           coalesce((x->>'vendidos')::int, 0), (x->>'alta')::timestamptz, nullif(x->>'codigo_barras', ''), nullif(x->>'unidad', ''),
           coalesce(array(select jsonb_array_elements_text(x->'grupos')), '{}'), coalesce((x->>'orden')::int, 0)
    from jsonb_array_elements(p_datos->'productos') x;
  end if;
  if p_datos ? 'variantes' then
    delete from online_variantes where local_id = p_local;
    insert into online_variantes (local_id, uid, producto_uid, grupo, nombre, precio, stock, orden)
    select p_local, v->>'uid', v->>'producto_uid', nullif(v->>'grupo', ''), v->>'nombre', (v->>'precio')::bigint,
           (v->>'stock')::numeric, coalesce((v->>'orden')::int, 0)
    from jsonb_array_elements(p_datos->'variantes') v;
  end if;
  if p_datos ? 'promos' then
    delete from online_promos where local_id = p_local;
    insert into online_promos (local_id, uid, nombre, tipo, datos, productos, categorias, desde, hasta, en_mayorista)
    select p_local, p->>'uid', p->>'nombre', p->>'tipo', coalesce(p->'datos', '{}'::jsonb),
           coalesce(array(select jsonb_array_elements_text(p->'productos')), '{}'),
           coalesce(array(select jsonb_array_elements_text(p->'categorias')), '{}'),
           (p->>'desde')::date, (p->>'hasta')::date, coalesce((p->>'en_mayorista')::boolean, false)
    from jsonb_array_elements(p_datos->'promos') p;
  end if;
  if p_datos ? 'cupones' then
    delete from online_cupones where local_id = p_local;
    insert into online_cupones (local_id, codigo, tipo, valor, minimo, usos_max, vence)
    select p_local, upper(c->>'codigo'), c->>'tipo', coalesce((c->>'valor')::numeric, 0), coalesce((c->>'minimo')::bigint, 0),
           (c->>'usos_max')::int, (c->>'vence')::date
    from jsonb_array_elements(p_datos->'cupones') c;
  end if;
  if p_datos ? 'listas' then
    delete from online_listas where local_id = p_local;
    insert into online_listas (local_id, uid, nombre, solo_estos)
    select p_local, l->>'uid', l->>'nombre', coalesce((l->>'solo_estos')::boolean, false)
    from jsonb_array_elements(p_datos->'listas') l;
  end if;
  if p_datos ? 'listas_precios' then
    delete from online_listas_precios where local_id = p_local;
    insert into online_listas_precios (local_id, lista_uid, producto_uid, precio)
    select p_local, l->>'lista_uid', l->>'producto_uid', (l->>'precio')::bigint
    from jsonb_array_elements(p_datos->'listas_precios') l;
  end if;
end $$;

-- ── Acceso: solo las funciones (clave de servicio) ──────────────────────────
alter table public.online_categorias enable row level security;
alter table public.online_productos enable row level security;
alter table public.online_variantes enable row level security;
alter table public.online_promos enable row level security;
alter table public.online_cupones enable row level security;
alter table public.online_listas enable row level security;
alter table public.online_listas_precios enable row level security;
alter table public.mayoristas enable row level security;
alter table public.mayorista_sesiones enable row level security;
alter table public.pedidos_online enable row level security;
alter table public.pedidos_online_items enable row level security;
alter table public.avisame enable row level security;
alter table public.online_estadisticas enable row level security;

revoke all on public.online_categorias, public.online_productos, public.online_variantes, public.online_promos,
  public.online_cupones, public.online_listas, public.online_listas_precios, public.mayoristas, public.mayorista_sesiones,
  public.pedidos_online, public.pedidos_online_items, public.avisame, public.online_estadisticas from anon, authenticated;
revoke all on sequence public.pedidos_cambio_seq from anon, authenticated;
revoke execute on function public.pedido_crear(jsonb, jsonb) from public, anon, authenticated;
revoke execute on function public.online_publicar(uuid, jsonb) from public, anon, authenticated;
revoke execute on function public.online_sumar(uuid, text, text) from public, anon, authenticated;
revoke execute on function public.pedidos_marcar_cambio() from public, anon, authenticated;

-- ── Comprobantes de transferencia: privados (la PC los ve con un link temporal) ──
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('comprobantes', 'comprobantes', false, 5242880, array['image/webp', 'image/jpeg', 'image/png', 'application/pdf'])
on conflict (id) do update set public = false, file_size_limit = 5242880,
  allowed_mime_types = array['image/webp', 'image/jpeg', 'image/png', 'application/pdf'];
