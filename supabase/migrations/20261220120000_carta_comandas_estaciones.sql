-- Carta online: comandas por estación (cocina, barra, parrilla…), con su estado y sus horas, para los
-- cronómetros de la caja y del celular de la mesa. Una comanda = una ronda × una estación.
-- Las crea y las mueve la base sola, según el estado de la ronda; la caja marca "Listo" y "En la mesa".
-- Aplicada desde el chat de planificación con autorización de Ignacio (14/12/2026).

create table if not exists public.mesa_comandas (
  id uuid primary key default gen_random_uuid(),
  local_id uuid not null references public.locales(id) on delete cascade,
  sesion_id uuid not null references public.mesa_sesiones(id) on delete cascade,
  ronda_id uuid not null references public.mesa_rondas(id) on delete cascade,
  estacion text not null,                           -- el uid de la estación (cocina, barra o las del dueño)
  estado text not null default 'esperando'
    check (estado in ('esperando', 'en_estacion', 'listo', 'servido', 'rechazada')),
  pedida_en timestamptz not null default now(),     -- cuando la mesa envió la ronda
  en_estacion_desde timestamptz,                    -- cuando salió la comanda (ronda confirmada)
  listo_en timestamptz,
  servido_en timestamptz,
  cambio bigint not null default nextval('public.mesas_cambio_seq'),
  actualizado_en timestamptz not null default now(),
  unique (ronda_id, estacion)
);
create index if not exists mesa_comandas_cambio on public.mesa_comandas (local_id, cambio);
create index if not exists mesa_comandas_sesion on public.mesa_comandas (sesion_id);

drop trigger if exists mesa_comandas_cambio_tg on public.mesa_comandas;
create trigger mesa_comandas_cambio_tg before update on public.mesa_comandas
  for each row execute function public.mesas_marcar_cambio();
drop trigger if exists mesa_comandas_timbre_tg on public.mesa_comandas;
create trigger mesa_comandas_timbre_tg after insert or update on public.mesa_comandas
  for each row execute function public.mesas_timbre();

-- Deja las comandas de una ronda de acuerdo con sus platos: una por estación con algo pedido.
-- Una estación que quedó sin platos (el mozo los sacó) se borra, salvo que ya se haya servido.
create or replace function public.comandas_sincronizar(p_ronda uuid) returns void
language plpgsql set search_path = public as $$
declare r record;
begin
  select * into r from mesa_rondas where id = p_ronda;
  if r is null or r.estado = 'abierta' then return; end if;
  if r.estado = 'rechazada' then
    update mesa_comandas set estado = 'rechazada' where ronda_id = p_ronda and estado <> 'servido';
    return;
  end if;
  insert into mesa_comandas (local_id, sesion_id, ronda_id, estacion, estado, pedida_en, en_estacion_desde, servido_en)
  select r.local_id, r.sesion_id, r.id, e.estacion,
         case when r.estado = 'servida' then 'servido' when r.estado = 'en_cocina' then 'en_estacion' else 'esperando' end,
         coalesce(r.enviada_en, now()),
         case when r.estado in ('en_cocina', 'servida') then coalesce(r.confirmada_en, now()) end,
         case when r.estado = 'servida' then coalesce(r.servida_en, now()) end
  from (select distinct coalesce(nullif(i.sector, ''), 'cocina') as estacion
        from mesa_items i where i.ronda_id = r.id and i.cantidad > 0) e
  on conflict (ronda_id, estacion) do nothing;
  delete from mesa_comandas c
  where c.ronda_id = r.id and c.estado <> 'servido'
    and not exists (select 1 from mesa_items i where i.ronda_id = r.id and i.cantidad > 0
                    and coalesce(nullif(i.sector, ''), 'cocina') = c.estacion);
  if r.estado = 'en_cocina' then
    update mesa_comandas set estado = 'en_estacion', en_estacion_desde = coalesce(r.confirmada_en, now())
    where ronda_id = r.id and estado = 'esperando';
  elsif r.estado = 'servida' then
    update mesa_comandas set estado = 'servido', servido_en = coalesce(r.servida_en, now()),
      listo_en = coalesce(listo_en, r.servida_en, now())
    where ronda_id = r.id and estado in ('esperando', 'en_estacion', 'listo');
  end if;
end $$;

-- Cuando la ronda cambia de estado, sus comandas la siguen.
create or replace function public.rondas_a_comandas() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.estado is distinct from old.estado then
    perform comandas_sincronizar(new.id);
  end if;
  return null;
end $$;
drop trigger if exists mesa_rondas_comandas_tg on public.mesa_rondas;
create trigger mesa_rondas_comandas_tg after update on public.mesa_rondas
  for each row execute function public.rondas_a_comandas();

-- Cuando todas las comandas de una ronda están en la mesa, la ronda queda servida.
create or replace function public.comandas_a_ronda() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.estado = 'servido' and old.estado <> 'servido'
     and not exists (select 1 from mesa_comandas c where c.ronda_id = new.ronda_id and c.estado not in ('servido', 'rechazada')) then
    update mesa_rondas set estado = 'servida', servida_en = coalesce(servida_en, now())
    where id = new.ronda_id and estado = 'en_cocina';
  end if;
  return null;
end $$;
drop trigger if exists mesa_comandas_ronda_tg on public.mesa_comandas;
create trigger mesa_comandas_ronda_tg after update on public.mesa_comandas
  for each row execute function public.comandas_a_ronda();

-- Las rondas que ya estaban enviadas antes de esta migración también tienen sus comandas.
do $$
declare r record;
begin
  for r in select id from mesa_rondas where estado <> 'abierta' loop
    perform public.comandas_sincronizar(r.id);
  end loop;
end $$;

alter table public.mesa_comandas enable row level security;
revoke all on public.mesa_comandas from anon, authenticated;
revoke execute on function public.comandas_sincronizar(uuid) from public, anon, authenticated;
revoke execute on function public.rondas_a_comandas() from public, anon, authenticated;
revoke execute on function public.comandas_a_ronda() from public, anon, authenticated;
