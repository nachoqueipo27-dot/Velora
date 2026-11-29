// uid de las filas que se sincronizan (desde 3.7.0): UUID v4 en texto.

/** Expresión SQLite que arma un UUID v4 nuevo. */
export const UUID_SQL = `lower(hex(randomblob(4)) || '-' || hex(randomblob(2)) || '-4' || substr(hex(randomblob(2)), 2) || '-' || substr('89ab', 1 + (abs(random()) % 4), 1) || substr(hex(randomblob(2)), 2) || '-' || hex(randomblob(6)))`

export const nuevoUid = (): string => crypto.randomUUID()

/** uid fijo de un usuario de la base maestra, a partir de su DNI (el mismo en todas las PCs). */
export async function uidDeDni(dni: string): Promise<string> {
  return uidFijo('velora-usuario:' + dni)
}

/**
 * uid determinístico (SHA-256 de un texto, con forma de UUID): dos PCs que generan "la misma" fila
 * sin estar conectadas le ponen el mismo uid y la sincronización la une en una sola (39d).
 */
export async function uidFijo(texto: string): Promise<string> {
  const b = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(texto)))
  const h = Array.from(b.slice(0, 16), x => x.toString(16).padStart(2, '0')).join('')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}`
}
