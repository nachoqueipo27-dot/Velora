// Claves y opciones de las actualizaciones (41), sin dependencias: las usan el actualizador y el
// catálogo de la configuración.

export type ModoInstalacion = 'tranquilo' | 'cerrar' | 'noche' | 'preguntar'
export const MODOS: { id: ModoInstalacion; texto: string }[] = [
  { id: 'tranquilo', texto: 'Solas, en un momento tranquilo (recomendado)' },
  { id: 'cerrar', texto: 'Solas, al cerrar Velora' },
  { id: 'noche', texto: 'Solas, a la noche (si la PC queda prendida)' },
  { id: 'preguntar', texto: 'Preguntarme antes' },
]
export const MODO_FABRICA: ModoInstalacion = 'tranquilo'

export const CLAVE_MODO_ACTUALIZACION = 'actualizaciones_modo'
export const CLAVE_ESTADO_ACTUALIZACION = 'actualizaciones_estado'
