-- Actualizaciones de Velora (41): los instaladores dejan de ser públicos.
--   · versiones: cada versión publicada con sus notas, el archivo en el bucket, la firma del
--     actualizador de Tauri y en qué etapa está (borrador → prueba → publicada, o frenada).
--   · bucket privado `instaladores`: el instalador .exe de cada versión. La Edge Function
--     `actualizaciones` lo entrega con un link firmado que vence en 1 h, solo a las licencias con el
--     soporte al día.
-- Sin acceso público: solo la clave de servicio (las Edge Functions y `npm run publicar`).

create table if not exists public.versiones (
  id               bigint generated always as identity primary key,
  version          text not null unique check (version ~ '^[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.-]+)?$'),
  -- [{ "tipo": "Nuevo" | "Mejora" | "Arreglo", "titulo": "…", "detalle": "…" }]
  notas            jsonb not null default '[]'::jsonb,
  fecha            timestamptz not null default now(),
  -- Ruta dentro del bucket `instaladores` (ej. '4.1.0/Velora_4.1.0_x64-setup.exe').
  archivo          text not null,
  -- Contenido del .sig que genera el build (lo verifica el actualizador con la clave pública).
  firma            text not null,
  sha256           text not null,
  estado           text not null default 'borrador' check (estado in ('borrador', 'prueba', 'publicada', 'frenada')),
  -- En 'prueba', solo la ven estas licencias.
  licencias_prueba bigint[] not null default '{}',
  creado_en        timestamptz not null default now()
);

create index if not exists versiones_estado on public.versiones (estado);

alter table public.versiones enable row level security;
revoke all on public.versiones from public, anon, authenticated;

-- Bucket privado (sin políticas: solo la clave de servicio lee y escribe).
insert into storage.buckets (id, name, public)
values ('instaladores', 'instaladores', false)
on conflict (id) do update set public = false;
