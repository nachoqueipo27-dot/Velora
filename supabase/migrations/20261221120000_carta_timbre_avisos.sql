-- El timbre (mesas_timbre) mezclaba tipos: en mesa_avisos el id es bigint y en mesa_sesiones uuid,
-- y el CASE del declare fallaba fuera del bloque de excepción, así que frenaba el INSERT del aviso.
-- Ahora lee los ids como texto y todo va dentro del bloque: si el timbre falla, no suena, pero nunca
-- frena el guardado.
create or replace function public.mesas_timbre()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_fila jsonb;
  v_sesion uuid;
  v_canal text;
begin
  begin
    v_fila := to_jsonb(new);
    v_sesion := nullif(case when tg_table_name = 'mesa_sesiones' then v_fila->>'id' else v_fila->>'sesion_id' end, '')::uuid;
    select carta_canal into v_canal from locales where id = (v_fila->>'local_id')::uuid;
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
