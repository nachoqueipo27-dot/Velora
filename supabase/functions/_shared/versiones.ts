// Qué versión de Velora le toca a una PC (41). Puro: lo usa la Edge Function `actualizaciones` y lo
// prueba scripts/sync/probar-actualizaciones.ts.

export interface FilaVersion {
  version: string
  notas: { tipo: string; titulo: string; detalle?: string }[]
  fecha: string
  archivo: string
  firma: string
  estado: string
  licencias_prueba: number[] | null
}

// Semver con prerelease: 99.0.0-test < 99.0.0.
export const SEMVER = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/
export function compararVersiones(a: string, b: string): number {
  const x = SEMVER.exec(a.trim()), y = SEMVER.exec(b.trim())
  if (!x || !y) return 0
  for (let i = 1; i <= 3; i++) { const d = Number(x[i]) - Number(y[i]); if (d) return d > 0 ? 1 : -1 }
  if (!x[4] && !y[4]) return 0
  if (!x[4]) return 1
  if (!y[4]) return -1
  return x[4] < y[4] ? -1 : x[4] > y[4] ? 1 : 0
}

/** Las que puede recibir esta licencia: 'publicada', o 'prueba' si está en la lista. Nunca 'borrador' ni 'frenada'. */
export const disponiblesPara = <T extends FilaVersion>(vs: T[], licenciaId: number): T[] =>
  vs.filter(v => v.estado === 'publicada' || (v.estado === 'prueba' && (v.licencias_prueba ?? []).map(Number).includes(licenciaId)))

/** La más alta mayor que la instalada, o null. */
export function versionPara<T extends FilaVersion>(vs: T[], licenciaId: number, actual: string): T | null {
  if (!SEMVER.test(actual.trim())) return null
  return disponiblesPara(vs, licenciaId).sort((a, b) => compararVersiones(b.version, a.version)).find(v => compararVersiones(v.version, actual) > 0) ?? null
}

/** Las notas en texto, para el campo `notes` del actualizador de Tauri. */
export const notasTexto = (v: FilaVersion) => (v.notas ?? []).map(n => `${n.tipo}: ${n.titulo}${n.detalle ? ` ${n.detalle}` : ''}`).join('\n')
