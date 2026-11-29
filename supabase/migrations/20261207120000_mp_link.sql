-- 39b · Agenda de turnos: links de pago de Mercado Pago (Checkout) para las señas.
-- Cada link es una fila de mp_cobros de tipo 'link' con la preferencia; el pago se toma una sola
-- vez (payment_id único, como los QR y las transferencias).
alter table public.mp_cobros drop constraint if exists mp_cobros_tipo_check;
alter table public.mp_cobros add constraint mp_cobros_tipo_check check (tipo in ('qr', 'transferencia', 'link'));
alter table public.mp_cobros add column if not exists preferencia_id text unique;
alter table public.mp_cobros add column if not exists vence timestamptz;
