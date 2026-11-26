// Roles de fábrica de Velora (desde 2.7.0). Sin dependencias: lo usan permisos y acceso.

/** Rol de fábrica que corresponde a un nombre (los de antes de 2.7.0 también). */
export function rolDeFabrica(nombre: string): 'encargado' | 'cajero' | 'tecnico' {
  const n = nombre.trim().toLowerCase()
  if (n === 'encargado' || n === 'supervisor') return 'encargado'
  if (n === 'técnico' || n === 'tecnico' || n === 'técnica' || n === 'tecnica') return 'tecnico'
  return 'cajero'
}
