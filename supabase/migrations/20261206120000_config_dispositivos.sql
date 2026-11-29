-- Multi-local (38b): la "foto" de la configuración de cada PC, para copiarla a otra PC de la misma
-- licencia desde Configuración → Dispositivos (aunque la PC de origen esté apagada).
-- La sube cada PC cuando cambia su configuración y, como mínimo, una vez por día. Solo lleva lo que
-- el catálogo de la app marca para copiar o adaptar (src/lib/configuracion/catalogo.ts): nunca
-- tokens, claves ni contraseñas. Sin acceso público: solo la Edge Function `dispositivos`.
-- Solo una tabla nueva: nada cambia para 1 PC.

create table if not exists public.config_dispositivos (
  dispositivo_id  bigint primary key references public.dispositivos on delete cascade,
  licencia_id     bigint not null references public.licencias on delete cascade,
  datos           jsonb not null,
  version_app     text,
  actualizado_en  timestamptz not null default now()
);

create index if not exists config_dispositivos_licencia on public.config_dispositivos (licencia_id);

alter table public.config_dispositivos enable row level security;
revoke all on public.config_dispositivos from public, anon, authenticated;
