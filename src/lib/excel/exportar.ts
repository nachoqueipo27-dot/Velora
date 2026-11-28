import { getDb } from '../../db'
import { aPesos } from '../dinero'
import { puede } from '../permisos'
import { registrarActividad } from '../registrarActividad'
import { UNIDADES_MEDIDA } from '../../types/inventario'
import { COLUMNAS_CLIENTES, COLUMNAS_PRODUCTOS, COLUMNAS_PROVEEDORES, guardarXlsx } from './modelo'

// Exportar a Excel (desde 3.4.0): Inventario, Clientes y Proveedores, respetando los permisos (los
// costos solo si el rol los ve). Las columnas son las de la planilla modelo: se puede volver a importar.

const hoy = () => new Date().toISOString().slice(0, 10)
const unidad = (u: string) => UNIDADES_MEDIDA.find(x => x.value === u)?.label ?? 'Unidad'

/** Inventario: productos simples (los conjuntos se arman en Velora). Sin costos si el rol no los ve. */
export async function exportarInventario(): Promise<boolean> {
  if (!puede('inventario', 'ver')) throw new Error('Tu rol no puede ver el inventario.')
  // Costos y márgenes: solo quien edita Inventario (igual que en la pantalla).
  const conCosto = puede('inventario', 'editar')
  const db = await getDb()
  const prods = await db.select<any[]>(
    `SELECT p.*, c.nombre AS categoria_nombre,
       (SELECT pc.codigo FROM productos_codigos pc WHERE pc.producto_id = p.id ORDER BY pc.id LIMIT 1) AS codigo
     FROM productos p LEFT JOIN categorias c ON c.id = p.categoria_id
     WHERE p.tipo = 'simple' ORDER BY p.nombre`)
  const filas = prods.map(p => [
    p.nombre, p.codigo ?? '', p.codigo_sku ?? '', p.categoria_nombre ?? '', aPesos(p.precio ?? 0),
    ...(conCosto ? [aPesos(p.precio_costo ?? 0)] : []),
    p.stock ?? 0, p.stock_minimo ?? 0, unidad(p.unidad_medida), p.descripcion ?? '',
  ])
  const ok = await guardarXlsx(`productos_${hoy()}.xlsx`, [{ nombre: 'Productos', columnas: COLUMNAS_PRODUCTOS(conCosto), filas }])
  if (ok) await registrarActividad({ modulo: 'Inventario', accion: 'Exportó el inventario a Excel', detalle: `${filas.length} productos${conCosto ? '' : ' (sin costos)'}` })
  return ok
}

export async function exportarClientes(): Promise<boolean> {
  if (!puede('clientes', 'ver')) throw new Error('Tu rol no puede ver los clientes.')
  const db = await getDb()
  const cl = await db.select<any[]>('SELECT * FROM clientes ORDER BY nombre')
  const ok = await guardarXlsx(`clientes_${hoy()}.xlsx`, [{
    nombre: 'Clientes', columnas: COLUMNAS_CLIENTES,
    filas: cl.map(c => [c.nombre, c.documento ?? '', c.telefono ?? '', c.email ?? '', c.direccion ?? '', c.categoria ?? '', c.notas ?? '']),
  }])
  if (ok) await registrarActividad({ modulo: 'Clientes', accion: 'Exportó los clientes a Excel', detalle: `${cl.length} clientes` })
  return ok
}

export async function exportarProveedores(): Promise<boolean> {
  if (!puede('proveedores', 'ver')) throw new Error('Tu rol no puede ver los proveedores.')
  const db = await getDb()
  const pr = await db.select<any[]>('SELECT * FROM proveedores ORDER BY nombre')
  const ok = await guardarXlsx(`proveedores_${hoy()}.xlsx`, [{
    nombre: 'Proveedores', columnas: COLUMNAS_PROVEEDORES,
    filas: pr.map(p => [p.nombre, p.rubro ?? '', p.contacto ?? '', p.telefono ?? '', p.email ?? '', p.direccion ?? '', p.plazo_pago_dias ?? 0, p.notas ?? '']),
  }])
  if (ok) await registrarActividad({ modulo: 'Proveedores', accion: 'Exportó los proveedores a Excel', detalle: `${pr.length} proveedores` })
  return ok
}
