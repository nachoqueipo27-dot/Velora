-- 3.2.0: qué se hizo con cada cobro de Mercado Pago y datos del pagador solo para conciliar.
--
-- uso: 'venta' (lo tomó una venta o una deuda), 'suelto' (cobro suelto con concepto) o 'ignorado'
-- (no era del local; motivo). NULL = nadie lo tomó: si el pago entró, es un "cobro sin venta".
alter table public.mp_cobros add column if not exists uso text check (uso in ('venta', 'suelto', 'ignorado'));
alter table public.mp_cobros add column if not exists motivo text;

-- Lo anterior a 3.2.0: las transferencias reclamadas y los QR cobrados ya eran de una venta.
update public.mp_cobros set uso = 'venta'
where uso is null and (tipo = 'transferencia' or estado = 'processed');

-- Datos de quien paga (Mercado Pago: solo para conciliar). Del pagador queda el CUIL enmascarado
-- (20-****5678-3) y el nombre del banco; se borran la identificación completa, los datos
-- bancarios y cualquier email guardado como nombre.
update public.mp_cobros
set detalle = (detalle - 'payer_identification' - 'bank_transfer')
  || case when detalle -> 'payer_identification' ->> 'number' ~ '^[0-9]{11}$'
       then jsonb_build_object('cuil', substr(detalle -> 'payer_identification' ->> 'number', 1, 2) || '-****'
         || substr(detalle -> 'payer_identification' ->> 'number', 7, 4) || '-'
         || substr(detalle -> 'payer_identification' ->> 'number', 11, 1))
       else '{}'::jsonb end
  || case when detalle -> 'bank_transfer' -> 'payer' ->> 'long_name' is not null
       then jsonb_build_object('banco', detalle -> 'bank_transfer' -> 'payer' ->> 'long_name')
       else '{}'::jsonb end
where detalle ? 'payer_identification' or detalle ? 'bank_transfer';

update public.mp_cobros set payer_name = null where payer_name like '%@%';
