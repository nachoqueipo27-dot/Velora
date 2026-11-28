import { getDb } from '../../db'
import { exigirDueno } from '../../db/acceso'
import { useAuthGlobalStore } from '../../store/authGlobalStore'
import { useInventarioStore } from '../../store/inventarioStore'
import { useClientesStore } from '../../store/clientesStore'
import { useProveedoresStore } from '../../store/proveedoresStore'
import { ejecutarScript, entero, fechaSql, textoSql } from '../finanzas/sql'
import { registrarActividad } from '../registrarActividad'
import { usuarioActual } from './productos'
import type { TipoImportacion } from './campos'

// Importaciones anteriores y "Deshacer esta importación" (desde 3.4.0). Solo el dueño, y solo si
// nada de lo importado se usó después (ventas de esos productos; clientes o proveedores con
// movimientos). Deshacer borra lo creado y devuelve a lo de antes lo que se actualizó.

export interface Importacion {
  id: number
  tipo: TipoImportacion
  archivo: string
  creados: number
  actualizados: number
  salteados: number
  usuario: string
  creadoEn: string
  deshechaEn: string | null
}

export async function listarImportaciones(tipo?: TipoImportacion): Promise<Importacion[]> {
  const db = await getDb()
  const filas = await db.select<any[]>(
    `SELECT * FROM importaciones ${tipo ? 'WHERE tipo = ?' : ''} ORDER BY id DESC LIMIT 20`, tipo ? [tipo] : [])
  return filas.map(f => ({
    id: f.id, tipo: f.tipo, archivo: f.archivo, creados: f.creados, actualizados: f.actualizados, salteados: f.salteados,
    usuario: f.usuario, creadoEn: f.creado_en, deshechaEn: f.deshecha_en ?? null,
  }))
}

interface Item { entidad: string; entidad_id: number; accion: string; antes: string | null }

const lista = (ids: number[]) => ids.map(i => entero(i, 'id')).join(', ')

/** Cuántas filas de `tabla` usan esos ids en `columna` (0 si la tabla no existe o no hay ids). */
async function usos(tabla: string, columna: string, ids: number[], despues?: { columnaFecha: string; desde: string }): Promise<number> {
  if (!ids.length) return 0
  const db = await getDb()
  try {
    const f = await db.select<{ n: number }[]>(
      `SELECT COUNT(*) AS n FROM ${tabla} WHERE ${columna} IN (${lista(ids)})${despues ? ` AND ${despues.columnaFecha} > ${fechaSql(despues.desde)}` : ''}`)
    return f[0]?.n ?? 0
  } catch { return 0 }
}

/** Por qué no se puede deshacer, o null si se puede. */
export async function motivoNoDeshacer(imp: Importacion): Promise<string | null> {
  if (imp.deshechaEn) return 'Ya se deshizo.'
  const db = await getDb()
  const items = await db.select<Item[]>('SELECT entidad, entidad_id, accion, antes FROM importaciones_items WHERE importacion_id = ?', [imp.id])
  const de = (entidad: string, accion?: string) => items.filter(i => i.entidad === entidad && (!accion || i.accion === accion)).map(i => i.entidad_id)
  if (imp.tipo === 'productos') {
    const todos = [...new Set(de('producto'))]
    if (todos.length) {
      const f = await db.select<{ n: number }[]>(
        `SELECT COUNT(*) AS n FROM items_venta_pos i JOIN ventas_pos v ON v.id = i.venta_id
         WHERE i.producto_id IN (${lista(todos)}) AND v.creado_en > ${fechaSql(imp.creadoEn)}`)
      if ((f[0]?.n ?? 0) > 0) return 'Se vendieron productos de esta importación después de importarla.'
      // Un ingreso o ajuste posterior se perdería al volver el stock de antes.
      if (await usos('movimientos_stock', 'producto_id', todos, { columnaFecha: 'creado_en', desde: imp.creadoEn }) > 0) {
        return 'El stock de productos de esta importación cambió después de importarla (ingresos o ajustes).'
      }
    }
    const creados = de('producto', 'creado')
    const otros = (await Promise.all([
      usos('items_presupuesto', 'producto_id', creados), usos('items_orden_compra', 'producto_id', creados),
      usos('items_recepcion', 'producto_id', creados), usos('items_ingreso_stock', 'producto_id', creados),
      usos('conjunto_componentes', 'componente_id', creados), usos('items_devolucion', 'producto_id', creados),
      usos('lotes', 'producto_id', creados),
    ])).reduce((a, b) => a + b, 0)
    if (otros > 0) return 'Hay productos nuevos de esta importación que ya se usaron (presupuestos, compras, ingresos de stock o conjuntos).'
  } else if (imp.tipo === 'clientes') {
    const ids = de('cliente')
    const n = (await Promise.all(['ventas_pos', 'por_cobrar', 'presupuestos', 'ordenes_trabajo', 'citas', 'saldo_clientes', 'devoluciones', 'garantias', 'log_comunicaciones', 'cambios_pendientes']
      .map(t => usos(t, 'cliente_id', ids)))).reduce((a, b) => a + b, 0)
    if (n > 0) return 'Hay clientes de esta importación con ventas, cuentas o turnos cargados.'
  } else {
    const ids = de('proveedor')
    const n = (await Promise.all(['ordenes_compra', 'recepciones', 'por_pagar'].map(t => usos(t, 'proveedor_id', ids)))).reduce((a, b) => a + b, 0)
    if (n > 0) return 'Hay proveedores de esta importación con compras o pagos cargados.'
  }
  return null
}

/** Deshace la importación en una sola transacción. Lanza con el motivo si no se puede. */
export async function deshacerImportacion(imp: Importacion): Promise<void> {
  await exigirDueno(useAuthGlobalStore.getState().usuario?.dni ?? null, 'Solo el dueño puede deshacer una importación.')
  const motivo = await motivoNoDeshacer(imp)
  if (motivo) throw new Error(motivo)
  const db = await getDb()
  const items = await db.select<Item[]>('SELECT entidad, entidad_id, accion, antes FROM importaciones_items WHERE importacion_id = ? ORDER BY id DESC', [imp.id])
  const ahora = new Date().toISOString()
  const quien = usuarioActual()
  const nota = `Deshizo la importación de ${imp.archivo}`
  const ids = (entidad: string, accion: string) => items.filter(i => i.entidad === entidad && i.accion === accion).map(i => i.entidad_id)
  const s: string[] = []

  // Productos actualizados: vuelven los valores de antes (con su historial).
  for (const it of items.filter(i => i.entidad === 'producto' && i.accion === 'actualizado')) {
    const id = entero(it.entidad_id, 'producto')
    const antes = JSON.parse(it.antes ?? '{}') as { precio?: number; costo?: number; stock?: number }
    const set: string[] = []
    if (antes.precio !== undefined) {
      set.push(`precio = ${entero(antes.precio, 'precio')}`)
      s.push(`INSERT INTO historial_precios (producto_id, precio_anterior, precio_nuevo, porcentaje, motivo, tipo, aplicado_por, fecha, creado_en)
        SELECT id, precio, ${antes.precio}, NULL, ${textoSql(nota)}, 'precio', ${textoSql(quien)}, ${fechaSql(ahora)}, ${fechaSql(ahora)} FROM productos WHERE id = ${id};`)
    }
    if (antes.costo !== undefined) {
      set.push(`precio_costo = ${entero(antes.costo, 'costo')}`)
      s.push(`INSERT INTO historial_precios (producto_id, precio_anterior, precio_nuevo, porcentaje, motivo, tipo, aplicado_por, fecha, creado_en)
        SELECT id, COALESCE(precio_costo, 0), ${antes.costo}, NULL, ${textoSql(nota)}, 'costo', ${textoSql(quien)}, ${fechaSql(ahora)}, ${fechaSql(ahora)} FROM productos WHERE id = ${id};`)
    }
    if (antes.stock !== undefined) {
      if (typeof antes.stock !== 'number' || !Number.isFinite(antes.stock)) throw new Error('Dato inválido (stock).')
      set.push(`stock = ${antes.stock}`)
      s.push(`INSERT INTO movimientos_stock (producto_id, tipo, cantidad, motivo, fecha, creado_en) VALUES (${id}, 'ajuste', ${antes.stock}, ${textoSql(nota)}, ${fechaSql(ahora)}, ${fechaSql(ahora)});`)
    }
    if (set.length) s.push(`UPDATE productos SET ${set.join(', ')}, actualizado_en = ${fechaSql(ahora)} WHERE id = ${id};`)
  }
  // Códigos agregados a productos que ya existían.
  const codigos = ids('codigo', 'creado')
  if (codigos.length) s.push(`DELETE FROM productos_codigos WHERE id IN (${lista(codigos)});`)
  // Productos nuevos: se borran con lo suyo.
  const prods = ids('producto', 'creado')
  if (prods.length) {
    const l = lista(prods)
    s.push(
      `DELETE FROM productos_codigos WHERE producto_id IN (${l});`,
      `DELETE FROM movimientos_stock WHERE producto_id IN (${l});`,
      `DELETE FROM historial_precios WHERE producto_id IN (${l});`,
      `DELETE FROM productos WHERE id IN (${l});`,
    )
  }
  // Categorías creadas, si quedaron vacías.
  for (const c of ids('categoria', 'creado')) {
    const id = entero(c, 'categoría')
    s.push(`DELETE FROM categorias WHERE id = ${id} AND NOT EXISTS (SELECT 1 FROM productos WHERE categoria_id = ${id});`)
  }
  const clientes = ids('cliente', 'creado')
  if (clientes.length) s.push(`DELETE FROM clientes WHERE id IN (${lista(clientes)});`)
  const proveedores = ids('proveedor', 'creado')
  if (proveedores.length) s.push(`DELETE FROM proveedores WHERE id IN (${lista(proveedores)});`)
  s.push(`UPDATE importaciones SET deshecha_en = ${fechaSql(ahora)} WHERE id = ${entero(imp.id, 'importación')};`)

  await ejecutarScript(db, s)
  await registrarActividad({
    modulo: imp.tipo === 'productos' ? 'Inventario' : imp.tipo === 'clientes' ? 'Clientes' : 'Proveedores',
    accion: 'Deshizo una importación desde Excel', entidadTipo: 'importacion', entidadId: imp.id,
    detalle: `${imp.archivo}: ${imp.creados} borrados, ${imp.actualizados} restaurados`,
  })
  if (imp.tipo === 'productos') { await useInventarioStore.getState().cargarProductos(); await useInventarioStore.getState().cargarCategorias() }
  else if (imp.tipo === 'clientes') await useClientesStore.getState().cargarClientes()
  else await useProveedoresStore.getState().cargarProveedores()
}
