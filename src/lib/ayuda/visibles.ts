import { ajustePorId, resolverSeccion } from '../configuracion/ajustes'
import { esModulo, seVe, type ModuloId } from '../rubros'
import type { Guia, Palabra } from './contenido'
import type { Problema } from './buscar'

// Qué se ve de la Ayuda (59): lo de un módulo, solo con ese módulo prendido. Una guía (y su tour) se
// entiende por su ruta; si no alcanza, lo dice con `modulos:` en sus datos del principio (con uno
// prendido alcanza). Este archivo es PURO: `esta` es moduloPrendido en la app.

type Esta = (id: ModuloId) => boolean

/** ¿Se ve esta pantalla o ajuste ("inventario/etiquetas", "configuracion/plano")? */
export function rutaSeVe(ruta: string, esta: Esta): boolean {
  const [pantalla, seccion] = ruta.split('/')
  if (pantalla !== 'configuracion') return seVe(ruta, esta)
  const ajuste = seccion ? ajustePorId(resolverSeccion(seccion) ?? '') : null
  return !ajuste?.modulos || ajuste.modulos.some(esta)
}

const conAlguno = (modulos: string[], esta: Esta) => modulos.filter(esModulo).some(esta)

export function guiaSeVe(g: Pick<Guia, 'modulos' | 'ruta' | 'pantalla'>, esta: Esta): boolean {
  if (g.modulos.length) return conAlguno(g.modulos, esta)
  const ruta = g.ruta ?? g.pantalla
  return !ruta || rutaSeVe(ruta, esta)
}
export const palabraSeVe = (p: Pick<Palabra, 'modulos'>, esta: Esta) => !p.modulos.length || conAlguno(p.modulos, esta)
export const problemaSeVe = (p: Pick<Problema, 'modulos'>, esta: Esta) => !p.modulos?.length || conAlguno(p.modulos, esta)
