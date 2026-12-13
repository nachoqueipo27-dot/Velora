-- Sitio web de Velora: expone al público solo número, fecha y notas de las versiones publicadas.
-- La tabla versiones sigue cerrada (archivo, firma, sha256 y licencias de prueba no se exponen).
create or replace function public.novedades_publicas(limite integer default 20)
returns table (version text, fecha timestamptz, notas jsonb)
language sql
stable
security definer
set search_path = public
as $$
  select v.version, v.fecha, coalesce(v.notas, '[]'::jsonb)
  from public.versiones v
  where v.estado = 'publicada'
  order by v.fecha desc
  limit least(greatest(coalesce(limite, 20), 1), 50);
$$;

revoke all on function public.novedades_publicas(integer) from public;
grant execute on function public.novedades_publicas(integer) to anon, authenticated;
