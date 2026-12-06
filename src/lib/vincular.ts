// Vincular un dispositivo nuevo (46, VincularDispositivo.dc.html): lo que se decide sin pantalla.
// Toda licencia incluye hasta 4 dispositivos a la vez (el límite lo dice el servidor: max_equipos).

export const MAX_DISPOSITIVOS = 4

/** Con 4 de 4 no se vincula otro (lo dice el servidor al activar; acá, el texto). */
export const mensajeLimite = (max = MAX_DISPOSITIVOS) =>
  `Tu licencia ya usa los ${max} dispositivos. Desvinculá uno desde Configuración › Dispositivos en otra PC.`

export interface Cupo {
  usados: number
  max: number
  libres: number
  lleno: boolean
}

/** Cuántos lugares usa la licencia (con esta PC si ya está vinculada). */
export function cupo(dispositivos: { es_esta?: boolean }[], max: number | null | undefined): Cupo {
  const m = max && max > 0 ? max : MAX_DISPOSITIVOS
  const usados = dispositivos.length
  return { usados, max: m, libres: Math.max(0, m - usados), lleno: usados >= m }
}

/** "Tu licencia ya tiene 3 dispositivos. Te queda 1 lugar de 4." (sin contar esta PC). */
export function textoCupoAlVincular(otros: number, max: number): string {
  const quedan = Math.max(0, max - otros)
  return `Tu licencia ya tiene ${otros} dispositivo${otros === 1 ? '' : 's'}. Te queda${quedan === 1 ? '' : 'n'} ${quedan} lugar${quedan === 1 ? '' : 'es'} de ${max}.`
}

/** "Te queda 1 lugar" / "Te quedan 2 lugares" (la tarjeta punteada de Dispositivos). */
export const textoLugares = (libres: number) => (libres === 1 ? 'Te queda 1 lugar' : `Te quedan ${libres} lugares`)

/**
 * ¿Se puede vincular esta PC como otra caja o local? Hace falta que alguna otra PC ya haya subido
 * sus datos: si la PC nueva (vacía) llegara primero al servidor, sería la "primera" de la licencia y
 * la que tiene los datos tendría que unirse a una base vacía.
 */
export function motivoParaNoVincular(otros: { ultima_sync: string | null; alias: string | null; nombre_equipo: string | null }[]): string | null {
  if (!otros.length) return null
  if (otros.some(d => !!d.ultima_sync)) return null
  const d = otros[0]
  return `Antes, abrí Velora con internet en ${d.alias || d.nombre_equipo || 'la otra computadora'} para que suba sus datos. Después volvé a esta pantalla.`
}
