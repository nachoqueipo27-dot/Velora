-- Licencia mensual (47): $ 50.000 por mes, hasta 4 dispositivos, vence a los 30 días de cada pago.
-- Los planes de pago único (completa, fundador, multilocal) no cambian en nada: su `vence` queda en
-- null y siguen con su soporte_hasta de siempre.
--
-- · licencias.vence: último día en que se puede usar la licencia mensual (día 31 sin pago: bloqueada).
-- · licencias.sync_aceptado_en: con el plan mensual y 1 PC todo queda local; recién cuando el dueño
--   vincula el segundo dispositivo y acepta el aviso ("Velora sincroniza tus datos por internet,
--   cifrados"), la licencia pasa a sincronizar (la marca la pone la Edge Function `validar`).
-- · Cada pago (registrar_pago o un insert en pagos_soporte) corre `vence` 30 días por mes pagado:
--   si todavía no venció, desde el vencimiento; si ya venció, desde hoy. El soporte del plan mensual
--   va junto con la licencia (soporte_hasta = vence).
-- Las fechas son las de Argentina (no las de UTC): una licencia no vence a las 21 h del día anterior.

begin;

alter table public.licencias drop constraint licencias_tipo_check;
alter table public.licencias add constraint licencias_tipo_check
  check (tipo in ('completa', 'fundador', 'multilocal', 'mensual'));

alter table public.licencias add column if not exists vence date;
alter table public.licencias add column if not exists sync_aceptado_en timestamptz;

-- ── Fechas ────────────────────────────────────────────────────────────────────

-- Hoy en Argentina.
create or replace function public.hoy_ar()
returns date
language sql
stable
set search_path = ''
as $$ select (now() at time zone 'America/Argentina/Buenos_Aires')::date $$;

-- La regla de renovación (la misma que prueba la app en scripts/sync/probar-licencia-mensual.ts):
-- pagar antes de que venza suma desde el vencimiento; con la licencia vencida, cuenta desde hoy.
create or replace function public.nuevo_vence(vence date, hoy date, meses int)
returns date
language sql
immutable
set search_path = ''
as $$
  select (case when nuevo_vence.vence is not null and nuevo_vence.vence >= nuevo_vence.hoy
               then nuevo_vence.vence else nuevo_vence.hoy end)
         + 30 * greatest(coalesce(nuevo_vence.meses, 1), 1)
$$;

-- ── Pagos: el mensual corre `vence`; los demás, el soporte como siempre ───────
create or replace function public.extender_soporte()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  update public.licencias l
     set vence = case when l.tipo = 'mensual' then public.nuevo_vence(l.vence, public.hoy_ar(), new.meses) else l.vence end,
         soporte_hasta = case when l.tipo = 'mensual'
                              then public.nuevo_vence(l.vence, public.hoy_ar(), new.meses)
                              else (greatest(current_date, coalesce(l.soporte_hasta, current_date))
                                    + make_interval(months => new.meses))::date end
   where l.id = new.licencia_id;
  return new;
end;
$$;

-- ── Crear: con 'mensual', 4 dispositivos y vence = hoy + 30 días × meses ───────
create or replace function public.crear_licencia(
  nombre_comercio text,
  telefono text default null,
  tipo text default 'completa',
  meses_soporte int default 1,
  fundador boolean default false
)
returns text
language plpgsql
set search_path = ''
as $$
declare
  v_cliente bigint;
  v_clave text;
  v_tipo text := case when crear_licencia.tipo = 'fundador' then 'completa' else crear_licencia.tipo end;
  v_fundador boolean := crear_licencia.fundador or crear_licencia.tipo = 'fundador';
  v_vence date := case when crear_licencia.tipo = 'mensual'
                       then public.hoy_ar() + 30 * greatest(coalesce(crear_licencia.meses_soporte, 1), 1) end;
begin
  insert into public.clientes (nombre_comercio, telefono)
  values (crear_licencia.nombre_comercio, crear_licencia.telefono)
  returning id into v_cliente;

  insert into public.licencias (cliente_id, tipo, fundador, max_equipos, soporte_hasta, vence)
  values (v_cliente, v_tipo, v_fundador, case when v_tipo in ('multilocal', 'mensual') then 4 else 1 end,
          coalesce(v_vence, (current_date + make_interval(months => greatest(coalesce(crear_licencia.meses_soporte, 0), 0)))::date),
          v_vence)
  returning clave into v_clave;

  insert into public.eventos_licencia (licencia_id, tipo, detalle)
  select id, 'creada', jsonb_build_object('comercio', crear_licencia.nombre_comercio, 'tipo', v_tipo, 'fundador', v_fundador, 'vence', v_vence)
    from public.licencias where clave = v_clave;
  return v_clave;
end;
$$;

-- ── Registrar un pago: igual que antes; devuelve hasta cuándo queda (vence en el mensual) ──
create or replace function public.registrar_pago(clave text, monto_pesos numeric, meses int default 1)
returns date
language plpgsql
set search_path = ''
as $$
declare
  v_licencia bigint;
  v_tipo text;
  v_hasta date;
  v_vence date;
begin
  select id, tipo into v_licencia, v_tipo from public.licencias l where l.clave = upper(trim(registrar_pago.clave));
  if v_licencia is null then raise exception 'No existe la licencia %', registrar_pago.clave; end if;

  insert into public.pagos_soporte (licencia_id, monto, meses)
  values (v_licencia, round(registrar_pago.monto_pesos * 100)::integer, registrar_pago.meses);

  select soporte_hasta, vence into v_hasta, v_vence from public.licencias where id = v_licencia;
  insert into public.eventos_licencia (licencia_id, tipo, detalle)
  values (v_licencia, 'pago', jsonb_build_object('monto_pesos', registrar_pago.monto_pesos, 'meses', registrar_pago.meses,
          'soporte_hasta', v_hasta, 'vence', v_vence, 'tipo', v_tipo));
  return case when v_tipo = 'mensual' then v_vence else v_hasta end;
end;
$$;

-- ── Las licencias mensuales: select * from licencias_mensuales(); ──────────────
create or replace function public.licencias_mensuales()
returns table (
  comercio text,
  telefono text,
  clave text,
  numero_cliente text,
  vence date,
  dias int,
  situacion text,
  dispositivos int,
  sincroniza boolean,
  ultimo_pago date
)
language sql
stable
set search_path = ''
as $$
  select c.nombre_comercio, c.telefono, l.clave, 'VELORA ' || lpad(l.id::text, 4, '0'), l.vence,
         (l.vence - public.hoy_ar())::int,
         case when l.estado <> 'activa' then l.estado
              when l.vence < public.hoy_ar() then 'vencida'
              when l.vence <= public.hoy_ar() + 7 then 'vence esta semana'
              else 'al día' end,
         (select count(*) from public.dispositivos d where d.licencia_id = l.id and d.desvinculado_en is null)::int,
         l.sync_aceptado_en is not null,
         (select max(p.fecha) from public.pagos_soporte p where p.licencia_id = l.id)
    from public.licencias l
    left join public.clientes c on c.id = l.cliente_id
   where l.tipo = 'mensual'
   order by l.vence nulls first, c.nombre_comercio;
$$;

revoke all on function public.hoy_ar() from public, anon, authenticated;
revoke all on function public.nuevo_vence(date, date, int) from public, anon, authenticated;
revoke all on function public.extender_soporte() from public, anon, authenticated;
revoke all on function public.crear_licencia(text, text, text, int, boolean) from public, anon, authenticated;
revoke all on function public.registrar_pago(text, numeric, int) from public, anon, authenticated;
revoke all on function public.licencias_mensuales() from public, anon, authenticated;

commit;
