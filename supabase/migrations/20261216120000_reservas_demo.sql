-- Local de muestra de reservas online: reservas.velorasistema.com.ar/barberia-demo (licencia demo #17).
-- Aplicada desde el chat de planificación con autorización de Ignacio (13/12/2026).
-- Todos los días (cron 'reservas-demo', 03:15 hora argentina) se renuevan los horarios de los próximos
-- 30 días, algunos turnos ocupados de ejemplo, y se borran las reservas de prueba que ya pasaron.
-- Solo toca el local 'barberia-demo'.

update public.locales set
  slug = 'barberia-demo', nombre = 'Barbería Don Lucho (muestra)', nombre_publico = 'Barbería Don Lucho',
  direccion = 'Palermo, CABA', horario_texto = 'Local de muestra · las reservas no son reales',
  color = '#2F5D50', whatsapp = null, reservas_activas = true,
  reservas_config = '{"anticipacion_dias":30,"minimo_horas":1,"cancelar_horas":24,"devolver_auto":true,"minutos_pago":15,"cualquiera":true,"franja_min":15}'::jsonb
where id = '3c77ebfe-8079-49b6-9e42-1630c79b40bb';

-- (Servicios y profesionales de muestra: cargados con reservas_publicar; ver el chat de planificación.)

create or replace function public.reservas_demo_refrescar() returns void
language plpgsql set search_path = public as $$
declare
  v_local constant uuid := '3c77ebfe-8079-49b6-9e42-1630c79b40bb';
  hoy date := (now() at time zone 'America/Argentina/Buenos_Aires')::date;
begin
  if not exists (select 1 from locales where id = v_local and slug = 'barberia-demo') then return; end if;
  delete from reservas where local_id = v_local and fin < now() - interval '1 day';
  delete from reservas_jornadas where local_id = v_local;
  insert into reservas_jornadas (local_id, profesional_uid, fecha, desde_min, hasta_min)
  select v_local, j.pro, d::date, j.desde, j.hasta
  from generate_series(hoy, hoy + 31, interval '1 day') d,
       (values ('d-lucho', 600, 840), ('d-lucho', 900, 1200), ('d-mati', 600, 1080), ('d-santi', 720, 1200)) j(pro, desde, hasta)
  where extract(isodow from d) between 2 and 6;
  delete from reservas_ocupado where local_id = v_local;
  insert into reservas_ocupado (local_id, profesional_uid, inicio, fin)
  select v_local, j.pro,
         (d::date + make_interval(mins => x.m)) at time zone 'America/Argentina/Buenos_Aires',
         (d::date + make_interval(mins => x.m + 60)) at time zone 'America/Argentina/Buenos_Aires'
  from generate_series(hoy, hoy + 31, interval '1 day') d,
       (values ('d-lucho', 600, 1200), ('d-mati', 600, 1080), ('d-santi', 720, 1200)) j(pro, desde, hasta),
       generate_series(0, 3) k,
       lateral (select j.desde + (abs(hashtext(d::date::text || j.pro || k::text)) % ((j.hasta - j.desde - 60) / 15)) * 15 as m) x
  where extract(isodow from d) between 2 and 6
    and abs(hashtext(k::text || j.pro || d::date::text)) % 3 <> 0;
end $$;

revoke execute on function public.reservas_demo_refrescar() from public, anon, authenticated;
select cron.schedule('reservas-demo', '15 6 * * *', 'select public.reservas_demo_refrescar()');
