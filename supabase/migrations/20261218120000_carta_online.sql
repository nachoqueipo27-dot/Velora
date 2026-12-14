-- Carta online (carta.velorasistema.com.ar). Parte 2 de 2.
-- Mesas con QR fijo, sesiones de mesa, comensales, rondas por persona, avisos al mozo y pagos de la cuenta.
-- Igual que el resto: nadie lee estas tablas desde el navegador, todo pasa por carta-publico y carta-pc.
-- El "timbre": cada cambio manda un aviso sin datos por Realtime a un canal con nombre secreto
-- (el del local para la PC y el de la sesión para los celulares de la mesa). Al oírlo, cada uno vuelve a pedir.
-- Aplicada desde el chat de planificación con autorización de Ignacio (14/12/2026).

-- ── Ficha del local: canal secreto del timbre ───────────────────────────────
alter table public.locales
  add column if not exists carta_canal text not null default replace(gen_random_uuid()::text, '-', '');

-- ── Platos: agotado y modificadores ─────────────────────────────────────────
alter table public.online_productos add column if not exists agotado boolean not null default false;

create table if not exists public.online_mod_grupos (
  local_id uuid not null references public.locales(id) on delete cascade,
  uid text not null,
  nombre text not null,                            -- "Punto", "Guarnición", "Agregados", "Sacale"
  nombre_en text,
  tipo text not null default 'elegir' check (tipo in ('elegir', 'agregar', 'sacar')),
  minimo integer not null default 0,               -- 1 = obligatorio
  maximo integer not null default 1,
  orden integer not null default 0,
  primary key (local_id, uid)
);

create table if not exists public.online_mod_opciones (
  local_id uuid not null references public.locales(id) on delete cascade,
  uid text not null,
  grupo_uid text not null,
  nombre text not null,
  nombre_en text,
  precio bigint not null default 0,                -- centavos, se suma al plato
  agotado boolean not null default false,
  orden integer not null default 0,
  primary key (local_id, uid)
);
create index if not exists online_mod_opciones_grupo on public.online_mod_opciones (local_id, grupo_uid);

-- Para llevar: el pedido guarda las opciones y la observación de cada plato.
alter table public.pedidos_online_items
  add column if not exists opciones jsonb,
  add column if not exists observacion text;

-- ── Salones y mesas (los publica el plano de la PC) ─────────────────────────
create table if not exists public.salones (
  local_id uuid not null references public.locales(id) on delete cascade,
  uid text not null,
  nombre text not null,
  orden integer not null default 0,
  ancho integer, alto integer,
  lugares jsonb not null default '[]'::jsonb,      -- barra, cocina, baños, paredes… [{tipo,x,y,w,h,rot,texto}]
  primary key (local_id, uid)
);

create table if not exists public.mesas (
  id uuid primary key default gen_random_uuid(),
  local_id uuid not null references public.locales(id) on delete cascade,
  uid text not null,                               -- el id de la mesa en la PC
  qr text not null unique default upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10)),
  salon_uid text,
  numero text not null,
  personas integer,
  forma text,
  x numeric, y numeric, w numeric, h numeric, rot numeric,
  baja boolean not null default false,             -- se sacó del plano (el QR deja de funcionar)
  unique (local_id, uid)
);

-- ── Lo que pasa en las mesas ────────────────────────────────────────────────
create sequence if not exists public.mesas_cambio_seq;

create table if not exists public.mesa_sesiones (
  id uuid primary key default gen_random_uuid(),
  local_id uuid not null references public.locales(id) on delete cascade,
  mesa_id uuid not null references public.mesas(id) on delete cascade,
  estado text not null default 'abierta' check (estado in ('abierta', 'cuenta', 'pagada', 'cerrada')),
  abierta_por text not null default 'pc' check (abierta_por in ('pc', 'qr')),
  personas integer,
  mozo_uid text,
  mozo text,                                       -- nombre del mozo asignado al abrir
  observaciones text,                              -- para toda la mesa
  canal text not null default replace(gen_random_uuid()::text, '-', ''),
  venta_uid text,
  abierta_en timestamptz not null default now(),
  cerrada_en timestamptz,
  cambio bigint not null default nextval('public.mesas_cambio_seq'),
  actualizado_en timestamptz not null default now()
);
create unique index if not exists mesa_sesiones_una_abierta on public.mesa_sesiones (mesa_id) where estado <> 'cerrada';
create index if not exists mesa_sesiones_cambio on public.mesa_sesiones (local_id, cambio);

create table if not exists public.mesa_comensales (
  id uuid primary key default gen_random_uuid(),
  sesion_id uuid not null references public.mesa_sesiones(id) on delete cascade,
  nombre text not null,
  token_hash text not null unique,
  ip text,
  creado_en timestamptz not null default now()
);
create index if not exists mesa_comensales_sesion on public.mesa_comensales (sesion_id);
create index if not exists mesa_comensales_ip on public.mesa_comensales (ip, creado_en);

create table if not exists public.mesa_rondas (
  id uuid primary key default gen_random_uuid(),
  local_id uuid not null references public.locales(id) on delete cascade,
  sesion_id uuid not null references public.mesa_sesiones(id) on delete cascade,
  numero integer not null,
  estado text not null default 'abierta'
    check (estado in ('abierta', 'enviada', 'en_cocina', 'servida', 'rechazada')),
  observaciones text,
  mensaje text,                                    -- lo que el mozo le dice a la mesa al cambiar algo
  motivo text,                                     -- "No se puede"
  enviada_en timestamptz,
  confirmada_en timestamptz,
  servida_en timestamptz,
  cambio bigint not null default nextval('public.mesas_cambio_seq'),
  actualizado_en timestamptz not null default now(),
  unique (sesion_id, numero)
);
create unique index if not exists mesa_rondas_una_abierta on public.mesa_rondas (sesion_id) where estado = 'abierta';
create index if not exists mesa_rondas_cambio on public.mesa_rondas (local_id, cambio);

create table if not exists public.mesa_items (
  id bigint generated always as identity primary key,
  ronda_id uuid not null references public.mesa_rondas(id) on delete cascade,
  sesion_id uuid not null references public.mesa_sesiones(id) on delete cascade,
  comensal_id uuid references public.mesa_comensales(id) on delete set null,
  producto_uid text not null,
  nombre text not null,
  opciones jsonb not null default '[]'::jsonb,     -- [{grupo, nombre, precio, sacar?}]
  observacion text,
  sector text,
  cantidad integer not null check (cantidad >= 0),
  pedida integer,                                  -- la cantidad que se pidió, si el mozo la cambió
  precio bigint not null,                          -- unitario con las opciones
  total bigint not null,
  creado_en timestamptz not null default now()
);
create index if not exists mesa_items_ronda on public.mesa_items (ronda_id);
create index if not exists mesa_items_sesion on public.mesa_items (sesion_id);

create table if not exists public.mesa_avisos (
  id bigint generated always as identity primary key,
  local_id uuid not null references public.locales(id) on delete cascade,
  mesa_id uuid not null references public.mesas(id) on delete cascade,
  sesion_id uuid references public.mesa_sesiones(id) on delete cascade,
  comensal_id uuid references public.mesa_comensales(id) on delete set null,
  tipo text not null check (tipo in ('mozo', 'cuenta', 'abrio', 'llegamos', 'pagar_en_mesa', 'pagada')),
  motivo text,
  estado text not null default 'nuevo' check (estado in ('nuevo', 'avisado', 'atendido', 'mas_tarde')),
  a_quien text,                                    -- el mozo al que se le avisó
  creado_en timestamptz not null default now(),
  atendido_en timestamptz,
  cambio bigint not null default nextval('public.mesas_cambio_seq'),
  actualizado_en timestamptz not null default now()
);
create index if not exists mesa_avisos_cambio on public.mesa_avisos (local_id, cambio);
create index if not exists mesa_avisos_mesa on public.mesa_avisos (mesa_id, creado_en);

create table if not exists public.mesa_pagos (
  id uuid primary key default gen_random_uuid(),
  local_id uuid not null references public.locales(id) on delete cascade,
  sesion_id uuid not null references public.mesa_sesiones(id) on delete cascade,
  comensal_id uuid references public.mesa_comensales(id) on delete set null,
  nombre text,
  modo text not null check (modo in ('todo', 'iguales', 'lo_suyo', 'monto')),
  partes integer,
  monto bigint not null check (monto > 0),         -- lo que cubre de la cuenta
  propina bigint not null default 0,
  total bigint not null,
  medio text not null check (medio in ('mp', 'mesa')),
  estado text not null default 'pendiente' check (estado in ('pendiente', 'pagado', 'cancelado')),
  mp_ref text,
  mp_payment_id text,
  vence timestamptz,
  creado_en timestamptz not null default now(),
  pagado_en timestamptz,
  cambio bigint not null default nextval('public.mesas_cambio_seq'),
  actualizado_en timestamptz not null default now()
);
create index if not exists mesa_pagos_sesion on public.mesa_pagos (sesion_id);
create index if not exists mesa_pagos_cambio on public.mesa_pagos (local_id, cambio);

-- ── Cursor de cambios + timbre por Realtime ─────────────────────────────────
create or replace function public.mesas_marcar_cambio() returns trigger
language plpgsql set search_path = public as $$
begin
  new.cambio := nextval('public.mesas_cambio_seq');
  new.actualizado_en := now();
  return new;
end $$;

-- Aviso sin datos: solo "algo cambió". Si Realtime falla, el cambio se guarda igual.
create or replace function public.mesas_timbre() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_local uuid := new.local_id;
  v_sesion uuid := case when tg_table_name = 'mesa_sesiones' then new.id else (to_jsonb(new)->>'sesion_id')::uuid end;
  v_canal text;
begin
  begin
    select carta_canal into v_canal from locales where id = v_local;
    if v_canal is not null then
      perform realtime.send(jsonb_build_object('t', tg_table_name), 'cambio', 'carta:' || v_canal, false);
    end if;
    if v_sesion is not null then
      select canal into v_canal from mesa_sesiones where id = v_sesion;
      if v_canal is not null then
        perform realtime.send(jsonb_build_object('t', tg_table_name), 'cambio', 'mesa:' || v_canal, false);
      end if;
    end if;
  exception when others then
    null;
  end;
  return null;
end $$;

do $$
declare t text;
begin
  foreach t in array array['mesa_sesiones', 'mesa_rondas', 'mesa_avisos', 'mesa_pagos'] loop
    execute format('drop trigger if exists %I on public.%I', t || '_cambio_tg', t);
    execute format('create trigger %I before update on public.%I for each row execute function public.mesas_marcar_cambio()', t || '_cambio_tg', t);
    execute format('drop trigger if exists %I on public.%I', t || '_timbre_tg', t);
    execute format('create trigger %I after insert or update on public.%I for each row execute function public.mesas_timbre()', t || '_timbre_tg', t);
  end loop;
end $$;

-- Los platos no tienen cursor propio: tocan su ronda para que avance y suene el timbre.
create or replace function public.mesa_items_tocar_ronda() returns trigger
language plpgsql set search_path = public as $$
begin
  update mesa_rondas set actualizado_en = now() where id = coalesce(new.ronda_id, old.ronda_id);
  return null;
end $$;
drop trigger if exists mesa_items_ronda_tg on public.mesa_items;
create trigger mesa_items_ronda_tg after insert or update or delete on public.mesa_items
  for each row execute function public.mesa_items_tocar_ronda();

-- ── Publicar: modificadores ─────────────────────────────────────────────────
create or replace function public.online_publicar_carta(p_local uuid, p_datos jsonb) returns void
language plpgsql set search_path = public as $$
begin
  if p_datos ? 'mod_grupos' then
    delete from online_mod_grupos where local_id = p_local;
    insert into online_mod_grupos (local_id, uid, nombre, nombre_en, tipo, minimo, maximo, orden)
    select p_local, g->>'uid', g->>'nombre', nullif(g->>'nombre_en', ''), coalesce(g->>'tipo', 'elegir'),
           coalesce((g->>'minimo')::int, 0), coalesce((g->>'maximo')::int, 1), coalesce((g->>'orden')::int, 0)
    from jsonb_array_elements(p_datos->'mod_grupos') g;
  end if;
  if p_datos ? 'mod_opciones' then
    delete from online_mod_opciones where local_id = p_local;
    insert into online_mod_opciones (local_id, uid, grupo_uid, nombre, nombre_en, precio, agotado, orden)
    select p_local, o->>'uid', o->>'grupo_uid', o->>'nombre', nullif(o->>'nombre_en', ''), coalesce((o->>'precio')::bigint, 0),
           coalesce((o->>'agotado')::boolean, false), coalesce((o->>'orden')::int, 0)
    from jsonb_array_elements(p_datos->'mod_opciones') o;
  end if;
end $$;

-- Agotados sueltos (sin volver a publicar toda la carta).
create or replace function public.online_agotados(p_local uuid, p_productos text[], p_opciones text[]) returns void
language sql set search_path = public as $$
  update online_productos set agotado = (uid = any(p_productos)) where local_id = p_local and en_carta;
  update online_mod_opciones set agotado = (uid = any(p_opciones)) where local_id = p_local;
$$;

-- ── Publicar el plano: los salones se reemplazan; las mesas se conservan para que el QR no cambie ──
create or replace function public.carta_publicar_plano(p_local uuid, p_salones jsonb, p_mesas jsonb) returns text[]
language plpgsql set search_path = public as $$
declare v_abiertas text[]; v_uids text[];
begin
  select coalesce(array_agg(j->>'uid'), '{}') into v_uids from jsonb_array_elements(p_mesas) j;
  select coalesce(array_agg(m.uid), '{}') into v_abiertas
  from mesas m join mesa_sesiones s on s.mesa_id = m.id and s.estado <> 'cerrada'
  where m.local_id = p_local and not m.baja and not (m.uid = any(v_uids));
  if array_length(v_abiertas, 1) > 0 then
    return v_abiertas;                             -- una mesa abierta no se puede sacar
  end if;
  delete from salones where local_id = p_local;
  insert into salones (local_id, uid, nombre, orden, ancho, alto, lugares)
  select p_local, s->>'uid', s->>'nombre', coalesce((s->>'orden')::int, 0), (s->>'ancho')::int, (s->>'alto')::int,
         coalesce(s->'lugares', '[]'::jsonb)
  from jsonb_array_elements(p_salones) s;
  insert into mesas (local_id, uid, salon_uid, numero, personas, forma, x, y, w, h, rot, baja)
  select p_local, j->>'uid', j->>'salon_uid', j->>'numero', (j->>'personas')::int, j->>'forma',
         (j->>'x')::numeric, (j->>'y')::numeric, (j->>'w')::numeric, (j->>'h')::numeric, (j->>'rot')::numeric, false
  from jsonb_array_elements(p_mesas) j
  on conflict (local_id, uid) do update set salon_uid = excluded.salon_uid, numero = excluded.numero,
    personas = excluded.personas, forma = excluded.forma, x = excluded.x, y = excluded.y, w = excluded.w,
    h = excluded.h, rot = excluded.rot, baja = false;
  update mesas set baja = true where local_id = p_local and not (uid = any(v_uids));
  return '{}';
end $$;

-- ── Crear el pedido para llevar con opciones (reemplaza a la de la parte 1, mismo resultado) ──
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
  insert into pedidos_online_items (pedido_id, producto_uid, variante_uid, nombre, variante, cantidad, precio, total, promo, opciones, observacion)
  select v_id, i->>'producto_uid', nullif(i->>'variante_uid', ''), i->>'nombre', nullif(i->>'variante', ''),
         (i->>'cantidad')::numeric, (i->>'precio')::bigint, (i->>'total')::bigint, nullif(i->>'promo', ''),
         case when jsonb_typeof(i->'opciones') = 'array' and jsonb_array_length(i->'opciones') > 0 then i->'opciones' end,
         nullif(i->>'observacion', '')
  from jsonb_array_elements(p_items) i;
  return query select v_id, v_num;
end $$;

-- ── Ronda nueva con su número, sin carreras entre dos celulares de la misma mesa ──
create or replace function public.mesa_ronda_abierta(p_sesion uuid) returns uuid
language plpgsql set search_path = public as $$
declare v_id uuid; v_local uuid; v_num integer;
begin
  perform pg_advisory_xact_lock(hashtext('ronda-' || p_sesion::text));
  select r.id into v_id from mesa_rondas r where r.sesion_id = p_sesion and r.estado = 'abierta';
  if v_id is not null then return v_id; end if;
  select s.local_id into v_local from mesa_sesiones s where s.id = p_sesion;
  select coalesce(max(r.numero), 0) + 1 into v_num from mesa_rondas r where r.sesion_id = p_sesion;
  insert into mesa_rondas (local_id, sesion_id, numero) values (v_local, p_sesion, v_num) returning id into v_id;
  return v_id;
end $$;

-- ── Mercado Pago: la carta anota sus cobros como pedido o mesa ──────────────
alter table public.mp_cobros drop constraint if exists mp_cobros_uso_check;
alter table public.mp_cobros add constraint mp_cobros_uso_check
  check (uso = any (array['venta', 'suelto', 'ignorado', 'pedido_online', 'mesa']));

-- ── Acceso: solo las funciones (clave de servicio) ──────────────────────────
alter table public.online_mod_grupos enable row level security;
alter table public.online_mod_opciones enable row level security;
alter table public.salones enable row level security;
alter table public.mesas enable row level security;
alter table public.mesa_sesiones enable row level security;
alter table public.mesa_comensales enable row level security;
alter table public.mesa_rondas enable row level security;
alter table public.mesa_items enable row level security;
alter table public.mesa_avisos enable row level security;
alter table public.mesa_pagos enable row level security;

revoke all on public.online_mod_grupos, public.online_mod_opciones, public.salones, public.mesas, public.mesa_sesiones,
  public.mesa_comensales, public.mesa_rondas, public.mesa_items, public.mesa_avisos, public.mesa_pagos from anon, authenticated;
revoke all on sequence public.mesas_cambio_seq from anon, authenticated;
revoke execute on function public.mesas_marcar_cambio() from public, anon, authenticated;
revoke execute on function public.mesas_timbre() from public, anon, authenticated;
revoke execute on function public.mesa_items_tocar_ronda() from public, anon, authenticated;
revoke execute on function public.online_publicar_carta(uuid, jsonb) from public, anon, authenticated;
revoke execute on function public.online_agotados(uuid, text[], text[]) from public, anon, authenticated;
revoke execute on function public.carta_publicar_plano(uuid, jsonb, jsonb) from public, anon, authenticated;
revoke execute on function public.pedido_crear(jsonb, jsonb) from public, anon, authenticated;
revoke execute on function public.mesa_ronda_abierta(uuid) from public, anon, authenticated;
