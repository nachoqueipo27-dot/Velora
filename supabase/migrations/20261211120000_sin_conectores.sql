-- 42f: Tiendanube y Mercado Libre se sacan de la 4.0. Se borran las tablas que creó
-- 20261210120000_conectores.sql (estaban vacías; si tuvieran filas, la migración frena).
do $$
begin
  if exists (select 1 from public.conectores_cuentas) or exists (select 1 from public.conectores_eventos) then
    raise exception 'conectores_cuentas o conectores_eventos tienen filas: no se borran';
  end if;
end $$;
drop table if exists public.conectores_eventos;
drop table if exists public.conectores_cuentas;
