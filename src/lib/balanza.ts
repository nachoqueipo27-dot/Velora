import { getDb } from '../db'
import { verificadorValido } from './barras'
import { exigirEditar } from './permisos'
import { registrarActividad } from './registrarActividad'
import { formatearPesos } from './dinero'
import { mapProducto, useInventarioStore, validarPLU } from '../store/inventarioStore'
import type { Producto } from '../types/inventario'

// Códigos de balanza (desde 3.5.0). Las balanzas que imprimen etiquetas arman un EAN-13 así:
//   PP CCCCC VVVVV D  →  prefijo (20–28), producto (PLU), valor (peso o precio) y verificador.
// El 29 queda para los códigos internos de Velora (codigosInternos.ts): no se puede elegir.
// Viene apagado; se configura en Configuración → Productos y stock → Balanza y venta por peso.

export interface ConfigBalanza {
  activo: boolean
  /** '20' a '28'. */
  prefijo: string
  /** Dígitos del número de producto (PLU). El valor ocupa los que quedan: 10 − estos. */
  digitosProducto: number
  /** Qué trae el código. */
  trae: 'precio' | 'peso'
  /** Peso: 3 = gramos ("00750" → 0,750 kg). Precio: 0 = pesos enteros, 2 = con centavos. */
  decimales: number
}

export const BALANZA_POR_DEFECTO: ConfigBalanza = { activo: false, prefijo: '20', digitosProducto: 5, trae: 'precio', decimales: 0 }

export const PREFIJOS_BALANZA = ['20', '21', '22', '23', '24', '25', '26', '27', '28']

/** Dígitos del valor (peso o precio) con esta configuración. */
export const digitosValor = (c: ConfigBalanza) => 10 - c.digitosProducto

export interface EtiquetaBalanza {
  codigo: string
  /** PLU tal como viene en la etiqueta ("00123") y sin ceros adelante ("123"). */
  pluEtiqueta: string
  plu: string
  trae: 'precio' | 'peso'
  /** Precio: centavos. */
  importe: number | null
  /** Peso: kilos (o la unidad del producto). */
  peso: number | null
  partes: { prefijo: string; producto: string; valor: string; verificador: string }
}

/** Las partes del código (para el dibujo), aunque no sea una etiqueta válida. */
export function partesCodigo(codigo: string, c: ConfigBalanza) {
  const n = c.digitosProducto
  return { prefijo: codigo.slice(0, 2), producto: codigo.slice(2, 2 + n), valor: codigo.slice(2 + n, 12), verificador: codigo.slice(12, 13) }
}

/**
 * Lee una etiqueta de balanza: 13 dígitos con verificador válido que empiezan con el prefijo.
 * null si la balanza está apagada o el código no es una etiqueta.
 */
export function leerEtiqueta(codigo: string, c: ConfigBalanza): EtiquetaBalanza | null {
  if (!c.activo || !/^\d{13}$/.test(codigo) || !codigo.startsWith(c.prefijo) || !verificadorValido(codigo)) return null
  const partes = partesCodigo(codigo, c)
  const valor = Number(partes.valor)
  if (!Number.isFinite(valor)) return null
  const dec = Math.max(0, Math.min(4, Math.round(c.decimales)))
  // Centavos con aritmética entera: valor / 10^dec pesos.
  const importe = c.trae === 'precio' ? (dec <= 2 ? valor * 10 ** (2 - dec) : Math.round(valor / 10 ** (dec - 2))) : null
  const peso = c.trae === 'peso' ? Math.round((valor / 10 ** dec) * 1000) / 1000 : null
  return { codigo, pluEtiqueta: partes.producto, plu: partes.producto.replace(/^0+(?=\d)/, ''), trae: c.trae, importe, peso, partes }
}

/** Producto con ese PLU, o null. */
export async function productoPorPLU(plu: string): Promise<Producto | null> {
  const db = await getDb()
  const filas = await db.select<any[]>(
    `SELECT p.*, c.nombre AS categoria_nombre FROM productos p LEFT JOIN categorias c ON c.id = p.categoria_id WHERE p.plu = ? LIMIT 1`, [plu])
  return filas[0] ? mapProducto(filas[0]) : null
}

/**
 * Cantidad que representa la etiqueta para ese producto. Con precio: precio ÷ precio por kg,
 * redondeado a 3 decimales (el subtotal es el importe de la etiqueta). null si no se puede
 * (producto sin precio).
 */
export function cantidadDeEtiqueta(e: EtiquetaBalanza, p: Producto): number | null {
  if (e.trae === 'peso') return e.peso && e.peso > 0 ? e.peso : null
  if (!e.importe || p.precio <= 0) return null
  return Math.max(0.001, Math.round((e.importe / p.precio) * 1000) / 1000)
}

/** "0,756 kg" o "$ 8.450". */
export function textoValor(e: EtiquetaBalanza): string {
  return e.trae === 'peso'
    ? `${(e.peso ?? 0).toLocaleString('es-AR', { minimumFractionDigits: 3, maximumFractionDigits: 3 })} kg`
    : formatearPesos(e.importe ?? 0)
}

/** Una etiqueta que no se pudo sumar: el PLU no está cargado o el producto no tiene precio. */
export interface EtiquetaPendiente { etiqueta: EtiquetaBalanza; producto: Producto | null }

/** Si el código es una etiqueta de balanza que no da un producto, por qué. null si no es etiqueta. */
export async function revisarEtiqueta(codigo: string, c: ConfigBalanza): Promise<EtiquetaPendiente | null> {
  const etiqueta = leerEtiqueta(codigo, c)
  if (!etiqueta) return null
  return { etiqueta, producto: await productoPorPLU(etiqueta.plu) }
}

/** Le pone el PLU de la etiqueta a un producto que ya existe. Lanza si otro lo usa. */
export async function asignarPLU(productoId: number, plu: string): Promise<Producto> {
  exigirEditar('inventario')
  const db = await getDb()
  const n = await validarPLU(db, productoId, plu)
  await db.execute('UPDATE productos SET plu = ?, actualizado_en = ? WHERE id = ?', [n ?? null, new Date().toISOString(), productoId])
  await useInventarioStore.getState().cargarProductos()
  const p = useInventarioStore.getState().productos.find(x => x.id === productoId)
  if (!p) throw new Error('No se encontró el producto.')
  await registrarActividad({ modulo: 'Inventario', accion: 'Asignó un código de balanza', detalle: `${p.nombre}: PLU ${plu}`, entidadTipo: 'producto', entidadId: productoId })
  return p
}
