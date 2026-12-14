-- Catálogo online: la tabla de promos acepta la "2da unidad al X%" de Velora.
-- Aplicada desde el chat de planificación con autorización de Ignacio (14/12/2026).
alter table public.online_promos drop constraint if exists online_promos_tipo_check;
alter table public.online_promos add constraint online_promos_tipo_check
  check (tipo = any (array['nxm', 'pct', 'precio_cantidad', 'combo', 'segunda']));
