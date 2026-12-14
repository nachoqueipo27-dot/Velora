import { getDb } from '../../db'
import { ticketConfig } from '../ticket/config'
import { aEscPos, type Bloque } from '../ticket/escpos'
import { imprimirBytes, mensajeDeError } from '../ticket/impresora'

// Comandas (55): al confirmar una ronda sale una comanda por sector (cocina y barra), en la
// impresora de cada sector de ESTA PC (Configuración → Gastronomía → General; opcionales). Va
// directo a la térmica (ESC/POS), con el ancho y la página de códigos del ticket, en letra grande.
// Sin impresora del sector no se imprime: la cocina lo ve en Pedidos de la carta.
// Este archivo no lee nada de Supabase: los datos de la ronda los arma salon.ts.

export const CLAVE_COMANDAS = 'gastronomia_comandas'

export type Sector = 'cocina' | 'barra'
export const NOMBRE_SECTOR: Record<Sector, string> = { cocina: 'Cocina', barra: 'Barra' }

export interface ImpresorasComandas { cocina: string | null; barra: string | null }

export async function leerImpresorasComandas(): Promise<ImpresorasComandas> {
  const db = await getDb()
  const f = await db.select<{ valor: string }[]>('SELECT valor FROM configuracion WHERE clave = ?', [CLAVE_COMANDAS])
  try {
    const c = f[0] ? JSON.parse(f[0].valor) as Partial<ImpresorasComandas> : {}
    return { cocina: typeof c.cocina === 'string' && c.cocina ? c.cocina : null, barra: typeof c.barra === 'string' && c.barra ? c.barra : null }
  } catch { return { cocina: null, barra: null } }
}

export async function guardarImpresorasComandas(c: ImpresorasComandas): Promise<void> {
  const db = await getDb()
  await db.execute('INSERT INTO configuracion (clave, valor) VALUES (?, ?) ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor',
    [CLAVE_COMANDAS, JSON.stringify({ cocina: c.cocina || null, barra: c.barra || null })])
}

// ── El texto (puro) ─────────────────────────────────────────────────────────

export interface PlatoComanda {
  cantidad: number
  nombre: string
  opciones: { nombre: string; sacar?: boolean }[]
  observacion: string | null
  sector: Sector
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

/** Los sectores que tienen algo en la ronda (con cantidad > 0), en orden: cocina y barra. */
export const sectoresDe = (platos: PlatoComanda[]): Sector[] =>
  (['cocina', 'barra'] as Sector[]).filter(s => platos.some(p => p.sector === s && p.cantidad > 0))

/** Las líneas de la comanda de un sector (las usan el papel y la prueba). */
export function lineasComanda(d: DatosComanda, sector: Sector): string[] {
  const l: string[] = []
  l.push(`${NOMBRE_SECTOR[sector].toUpperCase()}${d.reimpresion ? ' · REIMPRESIÓN' : ''}`)
  l.push(`Mesa ${d.mesa}${d.salon ? ` · ${d.salon}` : ''} · Ronda ${d.ronda}`)
  l.push(`${d.hora}${d.mozo ? ` · ${d.mozo}` : ''}`)
  for (const p of d.platos.filter(x => x.sector === sector && x.cantidad > 0)) {
    l.push(`${p.cantidad}× ${p.nombre}`)
    for (const o of p.opciones) l.push(`  ${textoOpcion(o)}`)
    if (p.observacion?.trim()) l.push(`  «${p.observacion.trim()}»`)
  }
  if (d.observacionMesa?.trim()) l.push(`Para toda la mesa: «${d.observacionMesa.trim()}»`)
  return l
}

/** La comanda de un sector, en bloques del ticket (letra grande). */
export function bloquesComanda(d: DatosComanda, sector: Sector): Bloque[] {
  const b: Bloque[] = [
    { tipo: 'texto', texto: `${NOMBRE_SECTOR[sector].toUpperCase()}${d.reimpresion ? ' · REIMPRESIÓN' : ''}`, alinear: 'centro', negrita: true },
    { tipo: 'texto', texto: `Mesa ${d.mesa}`, alinear: 'centro', negrita: true, grande: true },
    { tipo: 'texto', texto: `${d.salon ? `${d.salon} · ` : ''}Ronda ${d.ronda}`, alinear: 'centro', negrita: true },
    { tipo: 'texto', texto: `${d.hora}${d.mozo ? ` · ${d.mozo}` : ''}`, alinear: 'centro' },
    { tipo: 'separador' },
  ]
  for (const p of d.platos.filter(x => x.sector === sector && x.cantidad > 0)) {
    b.push({ tipo: 'texto', texto: `${p.cantidad}× ${p.nombre}`, negrita: true, grande: true })
    for (const o of p.opciones) b.push({ tipo: 'texto', texto: `  ${textoOpcion(o)}`, negrita: !!o.sacar })
    if (p.observacion?.trim()) b.push({ tipo: 'texto', texto: `  «${p.observacion.trim()}»`, negrita: true })
    b.push({ tipo: 'espacio' })
  }
  if (d.observacionMesa?.trim()) b.push({ tipo: 'separador' }, { tipo: 'texto', texto: `Para toda la mesa: «${d.observacionMesa.trim()}»`, negrita: true })
  b.push({ tipo: 'espacio' }, { tipo: 'corte' })
  return b
}

// ── Imprimir ────────────────────────────────────────────────────────────────

export interface ResultadoComandas {
  /** Sectores que salieron en papel. */
  impresas: Sector[]
  /** Sectores sin impresora en esta PC (los ven en Pedidos de la carta). */
  sinImpresora: Sector[]
  /** Sectores que fallaron, con el motivo. */
  errores: { sector: Sector; mensaje: string }[]
}

/** Imprime la comanda de cada sector de la ronda. Nunca lanza. */
export async function imprimirComandas(d: DatosComanda): Promise<ResultadoComandas> {
  const r: ResultadoComandas = { impresas: [], sinImpresora: [], errores: [] }
  const sectores = sectoresDe(d.platos)
  if (!sectores.length) return r
  const [imp, cfg] = await Promise.all([leerImpresorasComandas(), ticketConfig()])
  for (const s of sectores) {
    const impresora = imp[s]
    if (!impresora) { r.sinImpresora.push(s); continue }
    try {
      await imprimirBytes(impresora, aEscPos(bloquesComanda(d, s), { ancho: cfg.ancho, pagina: cfg.pagina, qrNativo: cfg.qrNativo }))
      r.impresas.push(s)
    } catch (e) { r.errores.push({ sector: s, mensaje: mensajeDeError(e) }) }
  }
  return r
}

/** "Sin impresora de cocina: la cocina lo ve en Pedidos de la carta". null si salió todo. */
export function avisoComandas(r: ResultadoComandas): string | null {
  const partes: string[] = []
  for (const s of r.sinImpresora) partes.push(`Sin impresora de ${s === 'cocina' ? 'cocina' : 'barra'}: ${s === 'cocina' ? 'la cocina' : 'la barra'} lo ve en Pedidos de la carta`)
  for (const e of r.errores) partes.push(`No salió la comanda de ${NOMBRE_SECTOR[e.sector].toLowerCase()}: ${e.mensaje}`)
  return partes.length ? partes.join('. ') : null
}

/** Prueba de la impresora de un sector (Configuración → Gastronomía → General). */
export async function probarImpresoraComandas(sector: Sector, impresora: string): Promise<string | null> {
  try {
    const cfg = await ticketConfig()
    const ahora = new Date()
    const d: DatosComanda = {
      mesa: '7', salon: 'Salón', ronda: 1, hora: ahora.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', hour12: false }), mozo: 'Prueba',
      observacionMesa: null, platos: [{ cantidad: 1, nombre: 'Comanda de prueba', opciones: [{ nombre: 'cebolla', sacar: true }], observacion: 'Así sale la comanda', sector }],
    }
    await imprimirBytes(impresora, aEscPos(bloquesComanda(d, sector), { ancho: cfg.ancho, pagina: cfg.pagina, qrNativo: cfg.qrNativo }))
    return null
  } catch (e) { return mensajeDeError(e) }
}
