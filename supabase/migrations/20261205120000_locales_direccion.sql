-- Multi-local (4 de 4, desde 3.9.0): la dirección del local con los campos que usa Mercado Pago
-- (calle, número, localidad, provincia), opcional. Se pide al crear el local: así la sucursal de
-- Mercado Pago de ese local se crea sola con el primer QR, sin pedirla en medio de una venta.
-- Solo una columna nueva: nada cambia para 1 PC.

alter table public.locales add column if not exists direccion_mp jsonb;
