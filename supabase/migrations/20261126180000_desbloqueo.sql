-- Código de desbloqueo para el dueño que olvidó su contraseña (desde 2.7.0).
-- El dueño ve un número de solicitud en su PC y lo manda por WhatsApp a soporte. Ignacio corre en
-- el SQL Editor:   select codigo_desbloqueo('VLRA-XXXX-XXXX-XXXX', '123456');
-- y le pasa el código de 8 números. Vale 1 hora y un solo uso; la Edge Function `desbloquear` lo
-- canjea. El código no se guarda: solo su hash (sha256). Generar uno nuevo anula los anteriores.

create table public.codigos_desbloqueo (
  id          bigint generated always as identity primary key,
  licencia_id bigint not null references public.licencias,
  codigo_hash text not null,
  -- Número de solicitud que muestra la PC del dueño: si se cargó, el código vale solo con ese número.
  solicitud   text,
  creado_en   timestamptz not null default now(),
  expira_en   timestamptz not null,
  usado_en    timestamptz
);
create index codigos_desbloqueo_licencia on public.codigos_desbloqueo (licencia_id, expira_en);

create or replace function public.codigo_desbloqueo(clave_licencia text, solicitud text default null)
returns text
language plpgsql
volatile
set search_path = ''
as $$
declare
  v_licencia bigint;
  v_codigo text;
  v_solicitud text := nullif(regexp_replace(coalesce(codigo_desbloqueo.solicitud, ''), '\D', '', 'g'), '');
begin
  select id into v_licencia from public.licencias l where l.clave = upper(trim(codigo_desbloqueo.clave_licencia));
  if v_licencia is null then raise exception 'No existe la licencia %', codigo_desbloqueo.clave_licencia; end if;

  -- Los códigos anteriores sin usar dejan de valer.
  update public.codigos_desbloqueo set expira_en = now()
   where licencia_id = v_licencia and usado_en is null and expira_en > now();

  -- 8 números al azar (40 bits % 10^8: el sesgo es despreciable).
  v_codigo := lpad((('x' || encode(extensions.gen_random_bytes(5), 'hex'))::bit(40)::bigint % 100000000)::text, 8, '0');

  insert into public.codigos_desbloqueo (licencia_id, codigo_hash, solicitud, expira_en)
  values (v_licencia, encode(extensions.digest(v_codigo, 'sha256'), 'hex'), v_solicitud, now() + interval '1 hour');

  insert into public.eventos_licencia (licencia_id, tipo, detalle)
  values (v_licencia, 'codigo_desbloqueo', jsonb_build_object('desde', 'sql_editor', 'solicitud', v_solicitud));
  return v_codigo;
end;
$$;

alter table public.codigos_desbloqueo enable row level security;
revoke all on public.codigos_desbloqueo from anon, authenticated;
revoke all on function public.codigo_desbloqueo(text, text) from public, anon, authenticated;
