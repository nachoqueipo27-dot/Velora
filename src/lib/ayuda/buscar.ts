import type { Guia, Palabra, TextoPantalla } from './contenido'

// Buscador de la Ayuda (42b): sin internet, en guías, problemas, glosario y pantallas. No le
// importan los acentos ni las mayúsculas y tolera errores chicos ("credto", "factrua").

export const normalizar = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9ñ\s]/g, ' ')
const PALABRAS_VACIAS = new Set(['de', 'la', 'el', 'los', 'las', 'un', 'una', 'y', 'o', 'a', 'en', 'con', 'por', 'para', 'que', 'mi', 'como', 'se', 'lo', 'al', 'del'])
export const tokens = (s: string) => normalizar(s).split(/\s+/).filter(t => t.length > 1 && !PALABRAS_VACIAS.has(t))

/** Distancia de edición (con corte: si pasa de `max`, devuelve max + 1). */
function distancia(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    const cur = [i]
    let minFila = i
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
      minFila = Math.min(minFila, cur[j])
    }
    if (minFila > max) return max + 1
    prev = cur
  }
  return prev[b.length]
}

/** Qué tan bien coincide una palabra buscada con una del texto (0 = nada). */
function coincide(q: string, t: string): number {
  if (t === q) return 3
  if (t.startsWith(q) && q.length >= 3) return 2.4
  const max = q.length >= 7 ? 2 : q.length >= 4 ? 1 : 0
  if (max && distancia(q, t.slice(0, Math.max(q.length, t.length)), max) <= max) return 1.6
  return 0
}

/** Puntaje de un texto para la búsqueda: cada palabra buscada tiene que aparecer (o casi). */
export function puntaje(consulta: string[], campos: { texto: string; peso: number }[]): number {
  if (!consulta.length) return 0
  let total = 0
  for (const q of consulta) {
    let mejor = 0
    for (const c of campos) for (const t of tokens(c.texto)) mejor = Math.max(mejor, coincide(q, t) * c.peso)
    if (!mejor) return 0
    total += mejor
  }
  return total
}

export interface Problema { id: string; titulo: string; resumen: string; palabras: string; /** 59: solo con alguno de estos módulos prendido. */ modulos?: string[] }

export interface ResultadoAyuda {
  guias: { guia: Guia; puntos: number }[]
  problemas: { problema: Problema; puntos: number }[]
  glosario: { palabra: Palabra; puntos: number }[]
  pantallas: { pantalla: TextoPantalla; puntos: number }[]
  total: number
}

export function buscarEnAyuda(q: string, datos: { guias: Guia[]; problemas: Problema[]; glosario: Palabra[]; pantallas: TextoPantalla[] }): ResultadoAyuda {
  const c = tokens(q)
  const orden = <T extends { puntos: number }>(xs: T[]) => xs.filter(x => x.puntos > 0).sort((a, b) => b.puntos - a.puntos)
  const guias = orden(datos.guias.map(guia => ({ guia, puntos: puntaje(c, [
    { texto: guia.titulo, peso: 3 }, { texto: guia.resumen, peso: 1.5 }, { texto: guia.pasos.map(p => `${p.titulo} ${p.texto}`).join(' '), peso: 0.8 },
  ]) })))
  const problemas = orden(datos.problemas.map(problema => ({ problema, puntos: puntaje(c, [{ texto: problema.titulo, peso: 3 }, { texto: `${problema.resumen} ${problema.palabras}`, peso: 1.2 }]) })))
  const glosario = orden(datos.glosario.map(palabra => ({ palabra, puntos: puntaje(c, [{ texto: palabra.palabra, peso: 3 }, { texto: palabra.texto, peso: 1 }]) })))
  const pantallas = orden(datos.pantallas.map(pantalla => ({ pantalla, puntos: puntaje(c, [{ texto: pantalla.titulo, peso: 3 }, { texto: pantalla.texto, peso: 1 }]) })))
  return { guias, problemas, glosario, pantallas, total: guias.length + problemas.length + glosario.length + pantallas.length }
}
