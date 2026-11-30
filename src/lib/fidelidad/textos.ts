// Textos de fidelidad (42c): normalizar nombres de servicios y de clientas para agrupar lo que
// escribieron distinto ("Corte", "corte ", "CORTÉ") y encontrar los parecidos.

/** Minúsculas, sin acentos, sin signos y con un solo espacio. */
export function normalizarServicio(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/[^a-z0-9ñ+& ]+/g, ' ').replace(/\s+/g, ' ').trim()
}

/** Nombre de persona normalizado (sin acentos, sin títulos, con un solo espacio). */
export function normalizarNombre(s: string): string {
  return normalizarServicio(s).replace(/\b(sra|sr|srta|dra|dr)\b\.?/g, '').replace(/\s+/g, ' ').trim()
}

/** Distancia de edición (Levenshtein), con tope para cortar rápido. */
export function distancia(a: string, b: string, tope = 99): number {
  if (a === b) return 0
  if (Math.abs(a.length - b.length) > tope) return tope + 1
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    const cur = [i]
    let min = i
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
      if (cur[j] < min) min = cur[j]
    }
    if (min > tope) return tope + 1
    prev = cur
  }
  return prev[b.length]
}

/** ¿Son parecidos? (uno contiene al otro, o difieren en pocas letras según el largo). */
export function parecidos(a: string, b: string): boolean {
  if (!a || !b) return false
  if (a === b) return true
  const corto = a.length < b.length ? a : b, largo = a.length < b.length ? b : a
  // Abreviado ("brush" → "brushing", "pedi" → "pedicuría") o una palabra de más ("corte" → "corte dama").
  if (corto.length >= 4 && (largo.startsWith(corto) || largo.endsWith(' ' + corto))) return true
  const tope = corto.length <= 4 ? 1 : corto.length <= 8 ? 2 : 3
  return distancia(a, b, tope) <= tope
}

/** "Color + corte", "color y corte", "Color/Corte": las partes de un servicio combinado. */
export function partesDeServicio(s: string): string[] {
  const t = s.trim()
  if (!t) return []
  const partes = t.split(/\s*(?:\+|\/|&|,|\by\b|\be\b)\s*/i).map(x => x.trim()).filter(Boolean)
  return partes.length > 1 ? partes : [t]
}

/**
 * ¿Pueden ser la misma persona? (nombres ya normalizados). El apellido casi igual y el nombre igual,
 * abreviado ("vale" → "valeria") o con una letra cambiada. "camila ruiz" y "carla ruiz", no.
 */
export function nombresParecidos(a: string, b: string): boolean {
  if (!a || !b) return false
  if (a === b) return true
  const pa = a.split(' '), pb = b.split(' ')
  if (pa.length === 1 || pb.length === 1) return pa[0] === pb[0] || parecidos(a, b)
  const apA = pa[pa.length - 1], apB = pb[pb.length - 1]
  const apellido = apA === apB || (Math.min(apA.length, apB.length) >= 5 && distancia(apA, apB, 1) <= 1)
  const nA = pa[0], nB = pb[0]
  const corto = nA.length < nB.length ? nA : nB, largo = nA.length < nB.length ? nB : nA
  const nombre = nA === nB || (corto.length >= 3 && largo.startsWith(corto)) || (corto.length >= 5 && distancia(nA, nB, 1) <= 1)
  return apellido && nombre
}
