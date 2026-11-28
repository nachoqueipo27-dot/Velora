-- Datos del pago que informa Mercado Pago (para medir la prueba en vivo y auditar): fechas de
-- creación y aprobación, concepto, identificación del pagador y tipo de operación.
alter table public.mp_cobros add column if not exists detalle jsonb;
