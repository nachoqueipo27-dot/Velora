import { ticketConfig } from '../ticket/config'
import { aEscPos, type Bloque } from '../ticket/escpos'
import { imprimirBytes, mensajeDeError } from '../ticket/impresora'
import { ESTACIONES_FABRICA } from './cartaOnline'
import { leerEstaciones, leerEstacionesPC } from './estaciones'

// Comandas en papel (55; 58: por estación). Al confirmar una ronda sale una comanda por cada estación
// que tiene platos (Cocina, Barra y las que arme el dueño en Configuración → Gastronomía → Estaciones),
// en la impresora de esa estación en ESTA PC, con el nombre de la estación arriba. Va directo a la
// térmica (ESC/POS), con el ancho y la página de códigos del ticket, en letra grande.
//  - El sector de cada plato es el uid de su estación. Uno que ya no existe sale por Cocina.
//  - Sin impresora de la estación no se imprime: se ve en Comandas en vivo y en Pedidos de la carta.
// Este archivo no lee nada de Supabase: los datos de la ronda los arma salon.ts.

/** Lo que hace falta de una estación para su comanda. */
export interface EstacionComanda { uid: string; nombre: string }

export interface PlatoComanda {
  cantidad: number
  nombre: string
  opciones: { nombre: string; sacar?: boolean }[]
  observacion: string | null
  /** El uid de su estación (vacío = cocina). */
  sector: string | null
}

export interface DatosComanda {
  mesa: string
  salon: string | null
  ronda: number
  /** "21:14". */
  hora: string
  mozo: string | null
  /** "Para toda la mesa". */
  observacionMesa: string | null
  platos: PlatoComanda[]
  reimpresion?: boolean
}

/** "SIN cebolla" para lo que se saca; el resto, su nombre. */
export const textoOpcion = (o: { nombre: string; sacar?: boolean }) => (o.sacar ? `SIN ${o.nombre.replace(/^sin\s+/i, '')}` : o.nombre)

/** La estación de un plato: su sector si existe; si no (vacío o una que se sacó), Cocina. */
export const estacionDePlato = (sector: string | null | undefined, estaciones: EstacionComanda[] = ESTACIONES_FABRICA): string =>
  sector && estaciones.some(e => e.uid === sector) ? sector : 'cocina'

/** El nombre de una estación ("Cocina" si ya no existe). */
export const nombreEstacion = (uid: string, estaciones: EstacionComanda[] = ESTACIONES_FABRICA): string =>
  estaciones.find(e => e.uid === uid)?.nombre ?? estaciones.find(e => e.uid === 'cocina')?.nombre ?? 'Cocina'

/** Los uid de las estaciones que tienen algo en la ronda (con cantidad > 0), en el orden de la lista. */
export const sectoresDe = (platos: PlatoComanda[], estaciones: EstacionComanda[] = ESTACIONES_FABRICA): string[] =>
  estaciones.map(e => e.uid).filter(u => platos.some(p => p.cantidad > 0 && estacionDePlato(p.sector, estaciones) === u))

const estacionDe = (e: string | EstacionComanda, estaciones: EstacionComanda[]): EstacionComanda =>
  typeof e === 'string' ? { uid: e, nombre: nombreEstacion(e, estaciones) } : e

const platosDe = (d: DatosComanda, uid: string, estaciones: EstacionComanda[]) =>
  d.platos.filter(p => p.cantidad > 0 && estacionDePlato(p.sector, estaciones) === uid)

const titulo = (e: EstacionComanda, d: DatosComanda) => `${e.nombre.toUpperCase()}${d.reimpresion ? ' · REIMPRESIÓN' : ''}`

/** Las líneas de la comanda de una estación (las usan el papel y las pruebas). */
export function lineasComanda(d: DatosComanda, estacion: string | EstacionComanda, estaciones: EstacionComanda[] = ESTACIONES_FABRICA): string[] {
  const e = estacionDe(estacion, estaciones)
  const l: string[] = []
  l.push(titulo(e, d))
  l.push(`Mesa ${d.mesa}${d.salon ? ` · ${d.salon}` : ''} · Ronda ${d.ronda}`)
  l.push(`${d.hora}${d.mozo ? ` · ${d.mozo}` : ''}`)
  for (const p of platosDe(d, e.uid, estaciones)) {
    l.push(`${p.cantidad}× ${p.nombre}`)
    for (const o of p.opciones) l.push(`  ${textoOpcion(o)}`)
    if (p.observacion?.trim()) l.push(`  «${p.observacion.trim()}»`)
  }
  if (d.observacionMesa?.trim()) l.push(`Para toda la mesa: «${d.observacionMesa.trim()}»`)
  return l
}

/** La comanda de una estación, en bloques del ticket (letra grande). */
export function bloquesComanda(d: DatosComanda, estacion: string | EstacionComanda, estaciones: EstacionComanda[] = ESTACIONES_FABRICA): Bloque[] {
  const e = estacionDe(estacion, estaciones)
  const b: Bloque[] = [
    { tipo: 'texto', texto: titulo(e, d), alinear: 'centro', negrita: true },
    { tipo: 'texto', texto: `Mesa ${d.mesa}`, alinear: 'centro', negrita: true, grande: true },
    { tipo: 'texto', texto: `${d.salon ? `${d.salon} · ` : ''}Ronda ${d.ronda}`, alinear: 'centro', negrita: true },
    { tipo: 'texto', texto: `${d.hora}${d.mozo ? ` · ${d.mozo}` : ''}`, alinear: 'centro' },
    { tipo: 'separador' },
  ]
  for (const p of platosDe(d, e.uid, estaciones)) {
    b.push({ tipo: 'texto', texto: `${p.cantidad}× ${p.nombre}`, negrita: true, grande: true })
    for (const o of p.opciones) b.push({ tipo: 'texto', texto: `  ${textoOpcion(o)}`, negrita: !!o.sacar })
    if (p.observacion?.trim()) b.push({ tipo: 'texto', texto: `  «${p.observacion.trim()}»`, negrita: true })
    b.push({ tipo: 'espacio' })
  }
  if (d.observacionMesa?.trim()) b.push({ tipo: 'separador' }, { tipo: 'texto', texto: `Para toda la mesa: «${d.observacionMesa.trim()}»`, negrita: true })
  b.push({ tipo: 'espacio' }, { tipo: 'corte' })
  return b
}

// ── Qué imprimir (puro) ─────────────────────────────────────────────────────

export interface ComandaPapel {
  estacion: EstacionComanda
  /** La impresora de esta PC, o null (no se imprime). */
  impresora: string | null
  lineas: string[]
}

/** Una comanda por estación con platos, con su impresora (las usan imprimirComandas y las pruebas). */
export function comandasEnPapel(d: DatosComanda, estaciones: EstacionComanda[], impresoras: Record<string, string | null>): ComandaPapel[] {
  return sectoresDe(d.platos, estaciones).map(uid => {
    const estacion = { uid, nombre: nombreEstacion(uid, estaciones) }
    return { estacion, impresora: impresoras[uid] || null, lineas: lineasComanda(d, estacion, estaciones) }
  })
}

// ── Imprimir ────────────────────────────────────────────────────────────────

export interface ResultadoComandas {
  /** Estaciones que salieron en papel. */
  impresas: EstacionComanda[]
  /** Estaciones sin impresora en esta PC (se ven en Comandas en vivo). */
  sinImpresora: EstacionComanda[]
  /** Estaciones que fallaron, con el motivo. */
  errores: { estacion: EstacionComanda; mensaje: string }[]
}

async function enviar(impresora: string, d: DatosComanda, e: EstacionComanda, estaciones: EstacionComanda[]): Promise<void> {
  const cfg = await ticketConfig()
  await imprimirBytes(impresora, aEscPos(bloquesComanda(d, e, estaciones), { ancho: cfg.ancho, pagina: cfg.pagina, qrNativo: cfg.qrNativo }))
}

/** Imprime la comanda de cada estación de la ronda. Nunca lanza. */
export async function imprimirComandas(d: DatosComanda): Promise<ResultadoComandas> {
  const r: ResultadoComandas = { impresas: [], sinImpresora: [], errores: [] }
  try {
    const [estaciones, pc] = await Promise.all([leerEstaciones(), leerEstacionesPC()])
    for (const c of comandasEnPapel(d, estaciones, pc.impresoras)) {
      if (!c.impresora) { r.sinImpresora.push(c.estacion); continue }
      try {
        await enviar(c.impresora, d, c.estacion, estaciones)
        r.impresas.push(c.estacion)
      } catch (e) { r.errores.push({ estacion: c.estacion, mensaje: mensajeDeError(e) }) }
    }
  } catch (e) { r.errores.push({ estacion: { uid: 'cocina', nombre: 'Cocina' }, mensaje: mensajeDeError(e) }) }
  return r
}

/** "Postres sin impresora en esta PC: se ve en Comandas en vivo". null si salió todo. */
export function avisoComandas(r: ResultadoComandas): string | null {
  const partes: string[] = []
  const n = r.sinImpresora.map(e => e.nombre)
  if (n.length) partes.push(`${n.length === 1 ? n[0] : `${n.slice(0, -1).join(', ')} y ${n[n.length - 1]}`} sin impresora en esta PC: se ve en Comandas en vivo`)
  for (const e of r.errores) partes.push(`No salió la comanda de ${e.estacion.nombre}: ${e.mensaje}`)
  return partes.length ? partes.join('. ') : null
}

/** Prueba de la impresora de una estación (Configuración → Gastronomía → Estaciones): el mismo camino que la comanda. */
export async function probarImpresoraComandas(estacion: EstacionComanda, impresora: string): Promise<string | null> {
  try {
    const d: DatosComanda = {
      mesa: '7', salon: 'Salón', ronda: 1, hora: new Date().toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', hour12: false }), mozo: 'Prueba',
      observacionMesa: null, platos: [{ cantidad: 1, nombre: 'Comanda de prueba', opciones: [{ nombre: 'cebolla', sacar: true }], observacion: 'Así sale la comanda', sector: estacion.uid }],
    }
    await enviar(impresora, d, estacion, [estacion])
    return null
  } catch (e) { return mensajeDeError(e) }
}
