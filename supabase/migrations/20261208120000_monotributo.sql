-- 40b · Topes de las categorías del Monotributo (los publica ARCA; Ignacio los actualiza acá).
-- Una fila por categoría y vigencia: la app usa, para cada categoría, la de vigente_desde más
-- reciente que ya empezó. Son datos públicos: la función monotributo los devuelve sin licencia.
create table if not exists public.monotributo_categorias (
  id            bigint generated always as identity primary key,
  categoria     text not null check (categoria ~ '^[A-K]$'),
  tope_anual    bigint not null check (tope_anual > 0), -- centavos, como en la app
  vigente_desde date not null,
  creado_en     timestamptz not null default now(),
  unique (categoria, vigente_desde)
);
alter table public.monotributo_categorias enable row level security;
revoke all on public.monotributo_categorias from anon, authenticated;
