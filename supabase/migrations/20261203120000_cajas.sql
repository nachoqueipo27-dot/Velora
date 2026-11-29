-- Multi-local (3 de 4, desde 3.8.0): número de caja de cada PC de una licencia multi-local.
-- Lo asigna el servidor (el primero libre) cuando la PC elige su local; se libera al desvincular y
-- el dueño lo puede cambiar en Configuración → Dispositivos. La app lo usa para numerar: la caja 2
-- hace la venta 2000142 (ticket VTA2000142). Solo columnas nuevas: nada cambia para 1 PC.

alter table public.dispositivos
  add column if not exists nro_caja smallint check (nro_caja between 1 and 9);

-- Dos PCs vinculadas de la misma licencia no pueden tener el mismo número.
create unique index if not exists dispositivos_nro_caja
  on public.dispositivos (licencia_id, nro_caja)
  where desvinculado_en is null and nro_caja is not null;
