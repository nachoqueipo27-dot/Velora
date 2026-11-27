import { create } from 'zustand'
import { getDb } from '../../db'
import { exigirEditar } from '../permisos'
import { registrarActividad } from '../registrarActividad'
import { vigente, type Promocion, type TipoPromo } from './motor'

export * from './motor'

// Promociones automáticas (desde 2.9.0): Lista de precios → Promociones. Se guardan en la tabla
// promociones (config en JSON); el POS las aplica solas (posStore → motor.ts).

export const TIPOS_PROMO: { id: TipoPromo; label: string; ayuda: string }[] = [
  { id: 'nxm', label: '2x1 / NxM', ayuda: 'Llevás N y pagás M. Ej.: 2x1, 3x2. En productos o en toda una categoría.' },
  { id: 'segunda', label: 'Segunda unidad al X%', ayuda: 'Cada segunda unidad sale a un porcentaje del precio. Ej.: la segunda al 50%.' },
  { id: 'combo', label: 'Combo', ayuda: 'Un grupo de productos juntos a un precio fijo. Ej.: hamburguesa + papas + gaseosa a $ 9.000.' },
  { id: 'mayorista', label: 'Precio mayorista', ayuda: 'Desde N unidades, cada una sale a otro precio. Ej.: desde 12, $ 900 cada una.' },
  { id: 'medio_pago', label: 'Descuento por medio de pago', ayuda: 'Un porcentaje menos pagando en efectivo o por transferencia.' },
]

const mapear = (r: any): Promocion => ({
  id: r.id, nombre: r.nombre, tipo: r.tipo, config: JSON.parse(r.config),
  desde: r.desde ?? null, hasta: r.hasta ?? null, diasSemana: r.dias_semana ? JSON.parse(r.dias_semana) : null, activa: r.activa === 1,
} as Promocion)

export async function listarPromociones(): Promise<Promocion[]> {
  const db = await getDb()
  const filas = await db.select<any[]>('SELECT * FROM promociones ORDER BY activa DESC, nombre')
  const res: Promocion[] = []
  for (const f of filas) { try { res.push(mapear(f)) } catch (e) { console.error('promoción dañada', f.id, e) } }
  return res
}

// Omit distributivo: conserva qué config va con cada tipo.
export type DatosPromo = Promocion extends infer P ? (P extends Promocion ? Omit<P, 'id'> : never) : never

function validar(d: DatosPromo) {
  if (!d.nombre.trim()) throw new Error('Poné un nombre a la promoción.')
  if (d.desde && d.hasta && d.hasta < d.desde) throw new Error('La fecha de fin es anterior a la de inicio.')
  const c = d.config as any
  switch (d.tipo) {
    case 'nxm': if (!(c.n > c.m && c.m >= 1)) throw new Error('En NxM, N tiene que ser mayor que M (ej.: 2x1, 3x2).'); break
    case 'segunda': if (!(c.pct >= 0 && c.pct < 100)) throw new Error('El porcentaje de la segunda unidad va de 0 a 99.'); break
    case 'mayorista': if (!(c.desde >= 2 && c.precio > 0)) throw new Error('Poné desde cuántas unidades (2 o más) y el precio mayorista.'); break
    case 'combo': if (!(c.items?.length >= 2 && c.precio > 0)) throw new Error('El combo necesita al menos 2 productos y un precio.'); break
    case 'medio_pago': if (!(c.formas?.length && c.pct > 0 && c.pct < 100)) throw new Error('Elegí el medio de pago y un porcentaje entre 1 y 99.'); break
  }
  if (d.tipo !== 'combo' && d.tipo !== 'medio_pago' && !(c.productos?.length || c.categoriaId)) throw new Error('Elegí los productos o una categoría.')
}

export async function guardarPromocion(d: DatosPromo, id?: number): Promise<void> {
  exigirEditar('lista-precios')
  validar(d)
  const db = await getDb()
  const vals = [d.nombre.trim(), d.tipo, JSON.stringify(d.config), d.desde || null, d.hasta || null,
    d.diasSemana && d.diasSemana.length ? JSON.stringify(d.diasSemana) : null, d.activa ? 1 : 0]
  if (id) await db.execute('UPDATE promociones SET nombre = ?, tipo = ?, config = ?, desde = ?, hasta = ?, dias_semana = ?, activa = ? WHERE id = ?', [...vals, id])
  else await db.execute('INSERT INTO promociones (nombre, tipo, config, desde, hasta, dias_semana, activa, creado_en) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', [...vals, new Date().toISOString()])
  await registrarActividad({ modulo: 'Lista de precios', accion: id ? 'Editó una promoción' : 'Creó una promoción', detalle: d.nombre.trim() })
  await usePromosStore.getState().cargar()
}

export async function activarPromocion(id: number, activa: boolean): Promise<void> {
  exigirEditar('lista-precios')
  const db = await getDb()
  await db.execute('UPDATE promociones SET activa = ? WHERE id = ?', [activa ? 1 : 0, id])
  await usePromosStore.getState().cargar()
}

export async function borrarPromocion(id: number, nombre: string): Promise<void> {
  exigirEditar('lista-precios')
  const db = await getDb()
  await db.execute('DELETE FROM promociones WHERE id = ?', [id])
  await registrarActividad({ modulo: 'Lista de precios', accion: 'Borró una promoción', detalle: nombre })
  await usePromosStore.getState().cargar()
}

/** Las promociones cargadas para el POS (se recargan al guardar una). */
export const usePromosStore = create<{ promos: Promocion[]; cargadas: boolean; cargar: () => Promise<void> }>((set) => ({
  promos: [],
  cargadas: false,
  cargar: async () => set({ promos: await listarPromociones(), cargadas: true }),
}))

/** Las que valen ahora (para la pantalla del cliente, cuando exista). */
export async function promocionesVigentes(ahora = new Date()): Promise<Promocion[]> {
  const s = usePromosStore.getState()
  if (!s.cargadas) await s.cargar()
  return usePromosStore.getState().promos.filter(p => vigente(p, ahora))
}

export interface ResultadoPromo { promocionId: number; nombre: string; ventas: number; vendido: number; descontado: number }

/** Reportes: cuánto se vendió (con la promo aplicada) y cuánto se descontó por promoción. */
export async function resultadosPromociones(desde: string, hasta: string): Promise<ResultadoPromo[]> {
  const db = await getDb()
  const filas = await db.select<{ promocion_id: number; nombre: string; ventas: number; vendido: number; descontado: number }[]>(
    `SELECT promocion_id, MAX(nombre) AS nombre, COUNT(DISTINCT venta_id) AS ventas, SUM(vendido) AS vendido, SUM(ahorro) AS descontado
       FROM venta_promociones WHERE substr(fecha, 1, 10) BETWEEN ? AND ? GROUP BY promocion_id ORDER BY descontado DESC`, [desde, hasta])
  return filas.map(f => ({ promocionId: f.promocion_id, nombre: f.nombre, ventas: f.ventas, vendido: f.vendido ?? 0, descontado: f.descontado ?? 0 }))
}
