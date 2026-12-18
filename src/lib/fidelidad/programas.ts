import { getDb } from '../../db'
import { ejecutarScript, entero, enteroONull, textoSql } from '../finanzas/sql'
import { formatearPesos } from '../dinero'
import { moduloPrendido } from '../modulos'

// Premios de fidelidad (42c): tarjeta de sellos, puntos, niveles y cumpleaños; pueden estar varios
// activos a la vez. Los crean y editan el encargado y el dueño (acción "configurar_fidelidad").
// El saldo de cada clienta en cada premio es la suma de sus movimientos (fidelidad_movimientos).

export type TipoPrograma = 'sellos' | 'puntos' | 'niveles' | 'cumple'
export type ComisionModo = 'completa' | 'mitad' | 'nada' | 'fijo'
export type PremioSellos = 'gratis' | 'pct' | 'monto' | 'otro_servicio' | 'producto'

export interface ConfigSellos {
  /** Sellos para el premio (4, 5, 6, 8 o 10): el siguiente es el premio. */
  sellos: number
  premio: PremioSellos
  /** % (pct) o centavos (monto). */
  valor: number
  /** Importe mínimo de la línea para sumar sello (centavos; 0 = cualquier importe). */
  minimo: number
}
export interface ConfigPuntos {
  /** Centavos cobrados por cada punto ($ 1.000 = 1 punto → 100000). */
  cadaPesos: number
  /** Puntos que se canjean juntos y cuánto valen (centavos). */
  canjePuntos: number
  canjeMonto: number
  suman: 'todo' | 'servicios' | 'productos'
}
export interface Nivel { nombre: string; visitas: number; pct: number }
export interface ConfigNiveles { niveles: Nivel[]; aplica: 'servicios' | 'todo' }
export interface ConfigCumple { regalo: 'pct' | 'gratis' | 'producto'; pct: number; vale: 'mes' | 'semana' }

interface Base {
  id: number
  nombre: string
  servicioId: number | null
  servicioNombre: string | null
  premioProductoId: number | null
  premioNombre: string | null
  estado: 'activo' | 'pausado'
  /** ids de locales donde vale; null = todos. */
  locales: string[] | null
  comisionModo: ComisionModo
  /** Centavos, con comisionModo 'fijo'. */
  comisionValor: number
  venceMeses: number | null
  acumulable: boolean
  contarHistorial: boolean
  mostrarTicket: boolean
  avisar: boolean
}
export type Programa =
  | (Base & { tipo: 'sellos'; config: ConfigSellos })
  | (Base & { tipo: 'puntos'; config: ConfigPuntos })
  | (Base & { tipo: 'niveles'; config: ConfigNiveles })
  | (Base & { tipo: 'cumple'; config: ConfigCumple })

export const CONFIG_FABRICA = {
  sellos: { sellos: 6, premio: 'gratis', valor: 0, minimo: 0 } as ConfigSellos,
  puntos: { cadaPesos: 100000, canjePuntos: 100, canjeMonto: 500000, suman: 'todo' } as ConfigPuntos,
  niveles: { niveles: [{ nombre: 'Plata', visitas: 6, pct: 5 }, { nombre: 'Oro', visitas: 10, pct: 10 }], aplica: 'servicios' } as ConfigNiveles,
  cumple: { regalo: 'pct', pct: 20, vale: 'mes' } as ConfigCumple,
}

export const TIPOS: { id: TipoPrograma; nombre: string; detalle: string }[] = [
  { id: 'sellos', nombre: 'Tarjeta de sellos', detalle: 'Cada servicio suma un sello; al completarla, el premio.' },
  { id: 'puntos', nombre: 'Puntos', detalle: 'Suma puntos con lo que paga y los canjea como descuento.' },
  { id: 'niveles', nombre: 'Niveles', detalle: 'Según cuántas veces vino en el año, un % de descuento.' },
  { id: 'cumple', nombre: 'Cumpleaños', detalle: 'Un regalo en el mes o la semana de su cumpleaños.' },
]

type FilaPrograma = {
  id: number; nombre: string; tipo: TipoPrograma; config: string | null; servicio_id: number | null; servicio_nombre: string | null
  premio_producto_id: number | null; premio_nombre: string | null; estado: string; locales: string | null; comision_modo: string; comision_valor: number
  vence_meses: number | null; acumulable: number; contar_historial: number; mostrar_ticket: number; avisar: number
}

function deFila(f: FilaPrograma): Programa {
  let cfg: unknown = {}
  try { cfg = f.config ? JSON.parse(f.config) : {} } catch { /* config rota: la de fábrica */ }
  let locales: string[] | null = null
  try { locales = f.locales ? JSON.parse(f.locales) : null } catch { /* todos */ }
  return {
    id: f.id, nombre: f.nombre, tipo: f.tipo, config: { ...CONFIG_FABRICA[f.tipo], ...(cfg as object) },
    servicioId: f.servicio_id, servicioNombre: f.servicio_nombre, premioProductoId: f.premio_producto_id, premioNombre: f.premio_nombre,
    estado: f.estado === 'pausado' ? 'pausado' : 'activo', locales: locales?.length ? locales : null,
    comisionModo: (['completa', 'mitad', 'nada', 'fijo'].includes(f.comision_modo) ? f.comision_modo : 'completa') as ComisionModo, comisionValor: f.comision_valor ?? 0,
    venceMeses: f.vence_meses, acumulable: f.acumulable === 1, contarHistorial: f.contar_historial === 1, mostrarTicket: f.mostrar_ticket === 1, avisar: f.avisar === 1,
  } as Programa
}

/** Los premios (todos, o solo los activos). */
export async function listarProgramas(soloActivos = false): Promise<Programa[]> {
  // 59: con Fidelidad sacada no corre ningún programa: ni suma, ni vence, ni sale en el ticket.
  if (soloActivos && !moduloPrendido('fide')) return []
  const db = await getDb()
  const f = await db.select<FilaPrograma[]>(
    `SELECT f.*, s.nombre AS servicio_nombre, p.nombre AS premio_nombre FROM fidelidad_programas f
       LEFT JOIN productos s ON s.id = f.servicio_id LEFT JOIN productos p ON p.id = f.premio_producto_id
      ${soloActivos ? "WHERE f.estado = 'activo'" : ''} ORDER BY f.id`)
  return f.map(deFila)
}

/** ¿Vale en este local? (null = todos los locales; sin local conocido, vale). */
export const valeEnLocal = (p: Programa, local: string | null | undefined) => !p.locales || !local || p.locales.includes(local)

export type DatosPrograma = Omit<Base, 'id' | 'servicioNombre' | 'premioNombre'> & ({ tipo: 'sellos'; config: ConfigSellos } | { tipo: 'puntos'; config: ConfigPuntos } | { tipo: 'niveles'; config: ConfigNiveles } | { tipo: 'cumple'; config: ConfigCumple })

/** Crea o actualiza un premio. Devuelve el id. */
export async function guardarPrograma(id: number | null, d: DatosPrograma, usuario: string): Promise<number> {
  const nombre = d.nombre.trim()
  if (!nombre) throw new Error('Poné un nombre al premio.')
  if (d.tipo === 'sellos' && !d.servicioId) throw new Error('Elegí el servicio de la tarjeta.')
  if (d.tipo === 'sellos' && !(d.config.sellos >= 2)) throw new Error('La tarjeta necesita al menos 2 sellos.')
  if (d.tipo === 'niveles' && !d.config.niveles.length) throw new Error('Agregá al menos un nivel.')
  const db = await getDb()
  const ahora = new Date().toISOString()
  const valores = {
    nombre: textoSql(nombre), tipo: textoSql(d.tipo), config: textoSql(JSON.stringify(d.config)),
    servicio_id: enteroONull(d.servicioId, 'servicio'), premio_producto_id: enteroONull(d.premioProductoId, 'premio'),
    estado: textoSql(d.estado), locales: textoSql(d.locales?.length ? JSON.stringify(d.locales) : null),
    comision_modo: textoSql(d.comisionModo), comision_valor: String(entero(d.comisionValor || 0, 'comisión')),
    vence_meses: enteroONull(d.venceMeses, 'vencimiento'), acumulable: d.acumulable ? '1' : '0', contar_historial: d.contarHistorial ? '1' : '0',
    mostrar_ticket: d.mostrarTicket ? '1' : '0', avisar: d.avisar ? '1' : '0',
  }
  if (id) {
    await ejecutarScript(db, [`UPDATE fidelidad_programas SET ${Object.entries(valores).map(([k, v]) => `${k} = ${v}`).join(', ')}, actualizado_en = '${ahora}' WHERE id = ${entero(id, 'premio')};`])
    return id
  }
  await ejecutarScript(db, [`INSERT INTO fidelidad_programas (${Object.keys(valores).join(', ')}, creado_por, creado_en, actualizado_en)
    VALUES (${Object.values(valores).join(', ')}, ${textoSql(usuario)}, '${ahora}', '${ahora}');`])
  const [r] = await db.select<{ id: number }[]>('SELECT MAX(id) AS id FROM fidelidad_programas')
  return r.id
}

export async function cambiarEstadoPrograma(id: number, estado: 'activo' | 'pausado'): Promise<void> {
  const db = await getDb()
  await db.execute('UPDATE fidelidad_programas SET estado = ?, actualizado_en = ? WHERE id = ?', [estado, new Date().toISOString(), id])
}

/** Saldo de la clienta en cada premio (programa → suma de movimientos). */
export async function saldosDe(clienteId: number): Promise<Map<number, number>> {
  const db = await getDb()
  const f = await db.select<{ programa_id: number; saldo: number }[]>(
    'SELECT programa_id, SUM(cantidad) AS saldo FROM fidelidad_movimientos WHERE cliente_id = ? GROUP BY programa_id', [clienteId])
  return new Map(f.map(x => [x.programa_id, x.saldo ?? 0]))
}

/** Nivel según las visitas de los últimos 12 meses (índice 1..n; 0 = ninguno). */
export function nivelPorVisitas(cfg: ConfigNiveles, visitas12m: number): { indice: number; nivel: Nivel | null } {
  const orden = [...cfg.niveles].sort((a, b) => a.visitas - b.visitas)
  let indice = 0
  orden.forEach((n, i) => { if (visitas12m >= n.visitas) indice = i + 1 })
  return { indice, nivel: indice ? orden[indice - 1] : null }
}

/** Texto corto del premio de una tarjeta de sellos ("Corte gratis", "20 % en Color"…). */
export function textoPremio(p: Programa): string {
  if (p.tipo === 'sellos') {
    const s = p.servicioNombre ?? 'servicio'
    const c = p.config
    if (c.premio === 'gratis') return `${s} gratis`
    if (c.premio === 'pct') return `${c.valor} % en ${s.toLowerCase()}`
    if (c.premio === 'monto') return `${formatearPesos(c.valor)} en ${s.toLowerCase()}`
    if (c.premio === 'otro_servicio') return `${p.premioNombre ?? 'Un servicio'} gratis`
    return `${p.premioNombre ?? 'Un producto'} de regalo`
  }
  if (p.tipo === 'puntos') return `${p.config.canjePuntos} puntos = ${formatearPesos(p.config.canjeMonto)}`
  if (p.tipo === 'niveles') return p.config.niveles.map(n => `${n.nombre} ${n.pct} %`).join(' · ')
  const c = p.config
  return c.regalo === 'pct' ? `${c.pct} % en un servicio` : c.regalo === 'gratis' ? `${p.premioNombre ?? 'Un servicio'} gratis` : `${p.premioNombre ?? 'Un producto'} de regalo`
}

/**
 * "Contar lo que cada clienta ya hizo" (tarjeta de sellos): con lo hecho antes de hoy, cuántos
 * sellos arranca cada clienta. Si ya usó premios de esta tarjeta, lo que hizo desde el último; si
 * no, lo hecho módulo (sellos + 1): la que hizo 7 cortes con tarjeta de 6 ya tuvo su gratis.
 */
export function sellosIniciales(hechos: number, sellos: number, usadosDespuesDe: number | null): number {
  if (usadosDespuesDe !== null) return Math.min(usadosDespuesDe, sellos)
  return hechos % (sellos + 1)
}

/** Por premio: cuántas clientas lo tienen en marcha y cuántos canjes hubo este mes. */
export async function resumenProgramas(): Promise<Map<number, { clientas: number; canjesMes: number }>> {
  const db = await getDb()
  const r = new Map<number, { clientas: number; canjesMes: number }>()
  const d = new Date(), mes = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
  const con = await db.select<{ programa_id: number; n: number }[]>(
    `SELECT programa_id, COUNT(*) AS n FROM (SELECT programa_id, cliente_id FROM fidelidad_movimientos GROUP BY programa_id, cliente_id HAVING SUM(cantidad) > 0) GROUP BY programa_id`)
  const canjes = await db.select<{ programa_id: number; n: number }[]>(
    `SELECT i.premio_programa_id AS programa_id, COUNT(DISTINCT i.venta_id) AS n FROM items_venta_pos i JOIN ventas_pos v ON v.id = i.venta_id
      WHERE i.premio_programa_id IS NOT NULL AND substr(date(v.fecha, 'localtime'), 1, 7) = ? GROUP BY i.premio_programa_id`, [mes])
  const [cumple] = await db.select<{ n: number }[]>(`SELECT COUNT(*) AS n FROM clientes WHERE fecha_nacimiento IS NOT NULL AND fecha_nacimiento <> ''`)
  for (const p of await listarProgramas()) {
    r.set(p.id, { clientas: p.tipo === 'cumple' ? cumple?.n ?? 0 : con.find(x => x.programa_id === p.id)?.n ?? 0, canjesMes: canjes.find(x => x.programa_id === p.id)?.n ?? 0 })
  }
  return r
}

/** Regla del premio en una oración (tarjetas de Configuración → Fidelidad). */
export function reglaDe(p: Programa): string {
  const vence = p.venceMeses ? ` Vence si no viene en ${p.venceMeses === 12 ? '1 año' : `${p.venceMeses} meses`}.` : ''
  if (p.tipo === 'sellos') {
    const s = (p.servicioNombre ?? 'servicio').toLowerCase()
    const premio = p.config.premio === 'gratis' ? `el ${p.config.sellos + 1}.º es gratis`
      : p.config.premio === 'pct' ? `el ${p.config.sellos + 1}.º con ${p.config.valor} %`
      : p.config.premio === 'monto' ? `el ${p.config.sellos + 1}.º con ${formatearPesos(p.config.valor, { sinCentavosSiCero: true })} de descuento`
      : p.config.premio === 'otro_servicio' ? `${(p.premioNombre ?? 'otro servicio').toLowerCase()} gratis` : `${(p.premioNombre ?? 'un producto').toLowerCase()} de regalo`
    return `Cada ${p.config.sellos} ${s}, ${premio}.${p.config.minimo ? ` Suma desde ${formatearPesos(p.config.minimo, { sinCentavosSiCero: true })}.` : ''}${vence}`
  }
  if (p.tipo === 'puntos') return `${formatearPesos(p.config.cadaPesos, { sinCentavosSiCero: true })} = 1 punto. ${p.config.canjePuntos} puntos = ${formatearPesos(p.config.canjeMonto, { sinCentavosSiCero: true })} de descuento.${vence}`
  if (p.tipo === 'niveles') return [...p.config.niveles].sort((a, b) => a.visitas - b.visitas).map(n => `${n.nombre} desde ${n.visitas} visitas al año (${n.pct} %${p.config.aplica === 'servicios' ? ' en servicios' : ''})`).join('. ') + '.'
  return `${textoPremio(p)} durante ${p.config.vale === 'mes' ? 'el mes' : 'la semana'} del cumpleaños.`
}
