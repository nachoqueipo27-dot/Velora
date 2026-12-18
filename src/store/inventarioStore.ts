import { create } from 'zustand'
import { porCantidad } from '../lib/dinero'
import { getDb } from '../db'
import { registrarActividad } from '../lib/registrarActividad'
import { exigirEditar } from '../lib/permisos'
import { ErrorValidacion } from '../db/acceso'
import type { CodigoProducto } from '../lib/codigos'
import { esCodigoDeBalanza, PREFIJO_BALANZA } from '../lib/codigosInternos'
import { useEtiquetasStore } from './etiquetasStore'
import { aportarCodigos } from '../lib/codigosCompartidos'
import { ejecutarScript } from '../lib/finanzas/sql'
import { STOCK_POR_MOVIMIENTOS, sqlActualizarStock, sqlMovimientoStock, sqlRespaldarStock, stockPorMovimientos, type CambioStock } from '../sync/stock'
import type {
  Producto, Categoria, ComponenteConjunto, MovimientoStock, InformeRentabilidad, Trazabilidad, UnidadMedida,
} from '../types/inventario'

export interface ComponenteInput {
  componenteId: number
  cantidad: number
}

export interface NuevoProducto {
  nombre: string
  tipo: 'simple' | 'conjunto'
  descripcion: string
  categoriaId: number | null
  precio: number
  precioCosto: number
  monedaCosto: 'ARS' | 'USD'
  codigoSku: string
  stock: number
  stockMinimo: number
  imagen: string | null
  trazabilidad: Trazabilidad
  /** Meses de garantía; null o sin poner = el general de Configuración → Ticket. */
  garantiaMeses?: number | null
  /** Código de balanza (PLU, 3.5.0). undefined = no tocar; null o '' = sin PLU. */
  plu?: string | null
  /** 40 (ARCA): alícuota de IVA. undefined = no tocar; null = la de Configuración. */
  alicuotaIva?: string | null
  /** 51: "Mostrar en el catálogo online". undefined = no tocar (de fábrica, sí). */
  enCatalogo?: boolean
  /** 51: "Descripción para la web". undefined = no tocar. */
  descripcionOnline?: string
  unidadMedida: UnidadMedida
  activo: boolean
  /** Códigos de barras. undefined = no tocar los que ya tiene. */
  codigos?: CodigoProducto[]
  /** Solo al crear: alta como borrador desde el punto de venta. */
  borrador?: boolean
}

/** Nombre de los borradores creados desde el punto de venta. */
export const PREFIJO_BORRADOR = 'Producto sin nombre'

/** Un borrador deja de serlo cuando tiene nombre propio y precio. */
const estaCompleto = (d: { nombre: string; precio: number }) =>
  d.nombre.trim() !== '' && !d.nombre.startsWith(PREFIJO_BORRADOR) && d.precio > 0

interface InventarioStore {
  productos: Producto[]
  categorias: Categoria[]
  componentes: ComponenteConjunto[]
  movimientos: MovimientoStock[]
  informe: InformeRentabilidad[]
  loading: boolean
  productoSeleccionado: Producto | null

  cargarProductos: () => Promise<void>
  cargarCategorias: () => Promise<void>
  crearCategoria: (nombre: string) => Promise<number | null>
  /** Devuelve el id del producto creado. */
  crearProducto: (data: NuevoProducto, componentes: ComponenteInput[]) => Promise<number>
  actualizarProducto: (id: number, data: NuevoProducto, componentes: ComponenteInput[]) => Promise<void>
  /** Solo los códigos de barras (Agregar desde la ficha, sin abrir Editar). Lanza ErrorValidacion. */
  guardarCodigosProducto: (id: number, codigos: CodigoProducto[]) => Promise<void>
  eliminarProducto: (id: number) => Promise<void>
  seleccionarProducto: (p: Producto | null) => void
  cargarComponentes: (conjuntoId: number) => Promise<ComponenteConjunto[]>
  ajustarStock: (productoId: number, cantidad: number, tipo: 'entrada' | 'salida' | 'ajuste', motivo: string) => Promise<void>
  cargarMovimientos: (productoId: number) => Promise<void>
  obtenerSalidasPorProducto: (desdeISO?: string) => Promise<Map<number, number>>
  cargarInformeRentabilidad: () => Promise<void>
}

export const mapProducto = (r: any): Producto => ({
  id: r.id,
  nombre: r.nombre,
  tipo: r.tipo,
  descripcion: r.descripcion ?? '',
  categoriaId: r.categoria_id ?? null,
  categoriaNombre: r.categoria_nombre ?? '',
  precio: r.precio ?? 0,
  precioCosto: r.precio_costo ?? 0,
  monedaCosto: (r.moneda_costo ?? 'ARS') as 'ARS' | 'USD',
  codigoSku: r.codigo_sku ?? '',
  stock: r.stock ?? 0,
  stockMinimo: r.stock_minimo ?? 0,
  imagen: r.imagen ?? null,
  trazabilidad: (r.trazabilidad ?? 'ninguna') as Trazabilidad,
  garantiaMeses: r.garantia_meses ?? null,
  alicuotaIva: r.alicuota_iva ?? null,
  enCatalogo: r.en_catalogo !== 0,
  descripcionOnline: r.descripcion_online ?? '',
  plu: r.plu ?? null,
  unidadMedida: (r.unidad_medida ?? 'unidad') as UnidadMedida,
  duracionMin: r.duracion_min ?? null,
  activo: r.activo === 1 || r.activo === true,
  borrador: r.borrador === 1,
  controlaStock: r.controla_stock !== 0,
  creadoEn: r.creado_en,
  actualizadoEn: r.actualizado_en,
})

async function guardarComponentes(
  db: Awaited<ReturnType<typeof getDb>>,
  conjuntoId: number,
  componentes: ComponenteInput[],
) {
  await db.execute('DELETE FROM conjunto_componentes WHERE conjunto_id = ?', [conjuntoId])
  for (const c of componentes) {
    await db.execute(
      'INSERT INTO conjunto_componentes (conjunto_id, componente_id, cantidad) VALUES (?, ?, ?)',
      [conjuntoId, c.componenteId, c.cantidad]
    )
  }
}

type Db = Awaited<ReturnType<typeof getDb>>

/**
 * Valida los códigos de un producto: sin vacíos, sin repetidos y que ningún OTRO producto
 * los use (dice cuál). Lanza ErrorValidacion. Va antes de escribir nada.
 */
async function validarCodigos(db: Db, productoId: number | null, codigos: CodigoProducto[]): Promise<CodigoProducto[]> {
  const limpios = codigos
    .map(c => ({ ...c, codigo: c.codigo.trim() }))
    .filter(c => c.codigo !== '')
  const vistos = new Set<string>()
  for (const c of limpios) {
    if (vistos.has(c.codigo)) throw new ErrorValidacion(`El código ${c.codigo} está cargado dos veces.`)
    if (esCodigoDeBalanza(c.codigo)) {
      throw new ErrorValidacion(`Los códigos que empiezan con ${PREFIJO_BALANZA} quedan reservados para la balanza (${c.codigo}).`)
    }
    vistos.add(c.codigo)
    const otros = await db.select<{ nombre: string }[]>(
      `SELECT p.nombre FROM productos_codigos pc JOIN productos p ON p.id = pc.producto_id
       WHERE pc.codigo = ? AND pc.producto_id <> ? LIMIT 1`,
      [c.codigo, productoId ?? -1]
    )
    if (otros.length) throw new ErrorValidacion(`El código ${c.codigo} ya lo usa «${otros[0].nombre}».`)
    if (c.tipo === 'pack' && !(c.unidadesPorPack > 0)) {
      throw new ErrorValidacion(`Indicá cuántas unidades trae el pack ${c.codigo}.`)
    }
  }
  return limpios
}

/**
 * PLU de la balanza (3.5.0): solo dígitos, se guarda sin ceros adelante y no puede repetirse.
 * undefined = no tocar (devuelve undefined). Lanza ErrorValidacion.
 */
export async function validarPLU(db: Db, productoId: number | null, plu: string | null | undefined): Promise<string | null | undefined> {
  if (plu === undefined) return undefined
  const t = (plu ?? '').trim()
  if (!t) return null
  if (!/^\d{1,6}$/.test(t)) throw new ErrorValidacion('El código de balanza (PLU) son solo números, hasta 6.')
  const n = t.replace(/^0+(?=\d)/, '')
  const otros = await db.select<{ nombre: string }[]>('SELECT nombre FROM productos WHERE plu = ? AND id <> ? LIMIT 1', [n, productoId ?? -1])
  if (otros.length) throw new ErrorValidacion(`El código de balanza ${t} ya lo usa «${otros[0].nombre}».`)
  return n
}

/** Reemplaza los códigos del producto por los validados. */
async function guardarCodigos(db: Db, productoId: number, codigos: CodigoProducto[]) {
  const now = new Date().toISOString()
  await db.execute('DELETE FROM productos_codigos WHERE producto_id = ?', [productoId])
  for (const c of codigos) {
    await db.execute(
      'INSERT INTO productos_codigos (producto_id, codigo, tipo, unidades_por_pack, creado_en) VALUES (?, ?, ?, ?, ?)',
      [productoId, c.codigo, c.tipo, c.tipo === 'pack' ? c.unidadesPorPack : 1, now]
    )
  }
}

/** Base compartida (3.4.0): código y nombre del producto, en segundo plano. Solo los códigos de
 *  unidad (los de pack son otra presentación) y nunca de un borrador. */
async function aportarDe(db: Db, productoId: number, nombre: string, borrador: boolean) {
  if (borrador) return
  try {
    const cods = await db.select<{ codigo: string }[]>(`SELECT codigo FROM productos_codigos WHERE producto_id = ? AND tipo = 'unidad'`, [productoId])
    aportarCodigos(cods.map(c => ({ codigo: c.codigo, nombre })))
  } catch (e) { console.error('aportar códigos', e) }
}

export const useInventarioStore = create<InventarioStore>((set, get) => ({
  productos: [],
  categorias: [],
  componentes: [],
  movimientos: [],
  informe: [],
  loading: false,
  productoSeleccionado: null,

  cargarProductos: async () => {
    set({ loading: true })
    try {
      const db = await getDb()
      const rows = await db.select<any[]>(
        `SELECT p.*, c.nombre as categoria_nombre
         FROM productos p LEFT JOIN categorias c ON p.categoria_id = c.id
         WHERE p.tipo <> 'libre' -- centinela de "Producto X" (ver seedConfiguracionBase)
         ORDER BY p.nombre ASC`
      )
      set({ productos: rows.map(mapProducto), loading: false })
    } catch (e) {
      console.error('cargarProductos', e)
      set({ loading: false })
    }
  },

  cargarCategorias: async () => {
    const db = await getDb()
    const rows = await db.select<any[]>('SELECT * FROM categorias ORDER BY nombre ASC')
    set({ categorias: rows.map(r => ({ id: r.id, nombre: r.nombre })) })
  },

  crearCategoria: async (nombre) => {
    exigirEditar('inventario')
    const db = await getDb()
    try {
      const res = await db.execute(
        'INSERT INTO categorias (nombre, creado_en) VALUES (?, ?)',
        [nombre, new Date().toISOString()]
      )
      await get().cargarCategorias()
      return Number(res.lastInsertId)
    } catch (e) {
      console.error('crearCategoria', e)
      return null
    }
  },

  crearProducto: async (data, componentes) => {
    exigirEditar('inventario')
    const db = await getDb()
    const now = new Date().toISOString()
    const codigos = data.codigos ? await validarCodigos(db, null, data.codigos) : []
    const plu = await validarPLU(db, null, data.plu)
    const res = await db.execute(
      `INSERT INTO productos
       (nombre, tipo, descripcion, categoria_id, precio, precio_costo, moneda_costo, codigo_sku, stock, stock_minimo, imagen, trazabilidad, unidad_medida, activo, borrador, creado_en, actualizado_en, garantia_meses, plu, alicuota_iva, en_catalogo, descripcion_online)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [data.nombre, data.tipo, data.descripcion, data.categoriaId, data.precio, data.precioCosto, data.monedaCosto,
       data.codigoSku, data.stock, data.stockMinimo, data.imagen, data.trazabilidad, data.unidadMedida, data.activo ? 1 : 0,
       data.borrador ? 1 : 0, now, now, data.garantiaMeses ?? null, plu ?? null, data.alicuotaIva ?? null,
       data.enCatalogo === false ? 0 : 1, data.descripcionOnline?.trim().slice(0, 300) || null]
    )
    const id = Number(res.lastInsertId)
    // Multi-local: el stock con que se crea queda respaldado por un movimiento (con 1 PC no hace nada).
    if (data.stock) await ejecutarScript(db, [sqlRespaldarStock(id, 'Stock inicial', now), ...sqlActualizarStock(id, { suma: 0 }, now)])
    if (data.tipo === 'conjunto') await guardarComponentes(db, id, componentes)
    if (codigos.length) await guardarCodigos(db, id, codigos)
    await registrarActividad({ modulo: 'Inventario', accion: 'Creó un producto', detalle: data.nombre, entidadTipo: 'producto', entidadId: id })
    await aportarDe(db, id, data.nombre, !!data.borrador)
    await get().cargarProductos()
    return id
  },

  guardarCodigosProducto: async (id, codigos) => {
    exigirEditar('inventario')
    const db = await getDb()
    const limpios = await validarCodigos(db, id, codigos)
    await guardarCodigos(db, id, limpios)
    await db.execute('UPDATE productos SET actualizado_en = ? WHERE id = ?', [new Date().toISOString(), id])
    const nombre = get().productos.find(p => p.id === id)?.nombre
    await registrarActividad({ modulo: 'Inventario', accion: 'Cambió los códigos de un producto', detalle: nombre, entidadTipo: 'producto', entidadId: id })
    const prod = get().productos.find(p => p.id === id)
    if (prod) await aportarDe(db, id, prod.nombre, prod.borrador)
    await get().cargarProductos()
    const sel = get().productoSeleccionado
    if (sel && sel.id === id) set({ productoSeleccionado: get().productos.find(p => p.id === id) ?? null })
  },

  actualizarProducto: async (id, data, componentes) => {
    exigirEditar('inventario')
    const db = await getDb()
    const now = new Date().toISOString()
    const codigos = data.codigos ? await validarCodigos(db, id, data.codigos) : null
    const plu = await validarPLU(db, id, data.plu)
    // Un borrador sigue siéndolo hasta que tenga nombre propio y precio.
    const previo = get().productos.find(p => p.id === id)
    const eraBorrador = previo?.borrador ?? false
    const sigueBorrador = eraBorrador && !estaCompleto(data)
    // Multi-local: el stock no se pisa desde la ficha (pudo cambiar en otra caja mientras estaba
    // abierta); si lo cambiaron acá, es un ajuste con su movimiento.
    const porMovimientos = await stockPorMovimientos(db)
    await db.execute(
      `UPDATE productos SET nombre=?, tipo=?, descripcion=?, categoria_id=?, precio=?, precio_costo=?, moneda_costo=?,
        codigo_sku=?, stock=CASE WHEN ${STOCK_POR_MOVIMIENTOS} THEN stock ELSE ? END, stock_minimo=?, imagen=?, trazabilidad=?, unidad_medida=?, activo=?, borrador=?, actualizado_en=?,
        garantia_meses=?, plu=?, alicuota_iva=?, en_catalogo=COALESCE(?, en_catalogo),
        descripcion_online=CASE WHEN ? THEN ? ELSE descripcion_online END WHERE id=?`,
      [data.nombre, data.tipo, data.descripcion, data.categoriaId, data.precio, data.precioCosto, data.monedaCosto,
       data.codigoSku, data.stock, data.stockMinimo, data.imagen, data.trazabilidad, data.unidadMedida, data.activo ? 1 : 0,
       sigueBorrador ? 1 : 0, now, data.garantiaMeses === undefined ? (previo?.garantiaMeses ?? null) : data.garantiaMeses,
       plu === undefined ? (previo?.plu ?? null) : plu, data.alicuotaIva === undefined ? (previo?.alicuotaIva ?? null) : data.alicuotaIva,
       data.enCatalogo === undefined ? null : data.enCatalogo ? 1 : 0,
       data.descripcionOnline === undefined ? 0 : 1, data.descripcionOnline?.trim().slice(0, 300) || null, id]
    )
    if (porMovimientos && previo && data.stock !== previo.stock) {
      await ejecutarScript(db, sqlMovimientoStock({ productoId: id, tipo: 'ajuste', cantidad: data.stock, motivo: 'Ajuste desde la ficha del producto', ahora: now }, { fija: data.stock }))
    }
    if (data.tipo === 'conjunto') await guardarComponentes(db, id, componentes)
    else await db.execute('DELETE FROM conjunto_componentes WHERE conjunto_id = ?', [id])
    if (codigos) await guardarCodigos(db, id, codigos)
    // Etiquetas con precio: avisar que la de este producto quedó vieja.
    if (previo && previo.precio !== data.precio) {
      await useEtiquetasStore.getState().registrarCambioPrecio([id]).catch(e => console.error('registrarCambioPrecio', e))
    }
    await registrarActividad({ modulo: 'Inventario', accion: 'Editó un producto', detalle: data.nombre, entidadTipo: 'producto', entidadId: id })
    await aportarDe(db, id, data.nombre, sigueBorrador)
    await get().cargarProductos()
    const sel = get().productoSeleccionado
    if (sel && sel.id === id) set({ productoSeleccionado: get().productos.find(p => p.id === id) ?? null })
  },

  eliminarProducto: async (id) => {
    exigirEditar('inventario')
    const db = await getDb()
    const previo = get().productos.find(p => p.id === id)
    // Los códigos primero: referencian al producto.
    await db.execute('DELETE FROM productos_codigos WHERE producto_id = ?', [id])
    await db.execute('DELETE FROM productos WHERE id = ?', [id])
    await db.execute('DELETE FROM conjunto_componentes WHERE conjunto_id = ? OR componente_id = ?', [id, id])
    await db.execute('DELETE FROM movimientos_stock WHERE producto_id = ?', [id])
    await registrarActividad({ modulo: 'Inventario', accion: 'Eliminó un producto', detalle: previo?.nombre, entidadTipo: 'producto', entidadId: id })
    await get().cargarProductos()
  },

  seleccionarProducto: (p) => set({ productoSeleccionado: p }),

  cargarComponentes: async (conjuntoId) => {
    const db = await getDb()
    const rows = await db.select<any[]>(
      `SELECT cc.*, p.nombre as componente_nombre, p.stock as stock_componente
       FROM conjunto_componentes cc JOIN productos p ON cc.componente_id = p.id
       WHERE cc.conjunto_id = ?`,
      [conjuntoId]
    )
    const comps: ComponenteConjunto[] = rows.map(r => ({
      id: r.id,
      conjuntoId: r.conjunto_id,
      componenteId: r.componente_id,
      componenteNombre: r.componente_nombre,
      cantidad: r.cantidad,
      stockComponente: r.stock_componente ?? 0,
    }))
    set({ componentes: comps })
    return comps
  },

  ajustarStock: async (productoId, cantidad, tipo, motivo) => {
    exigirEditar('inventario')
    const db = await getDb()
    const now = new Date().toISOString()
    const prod = get().productos.find(p => p.id === productoId)
    if (!prod) return
    let nuevoStock = prod.stock
    if (tipo === 'entrada') nuevoStock = prod.stock + cantidad
    else if (tipo === 'salida') nuevoStock = Math.max(0, prod.stock - cantidad)
    else nuevoStock = cantidad // ajuste: valor absoluto
    // El movimiento y el stock juntos (sync/stock): con 1 PC queda en nuevoStock, como siempre.
    const cambio: CambioStock = tipo === 'entrada' ? { suma: cantidad } : tipo === 'salida' ? { resta: cantidad, comoAntes: nuevoStock } : { fija: cantidad }
    await ejecutarScript(db, sqlMovimientoStock({ productoId, tipo, cantidad, motivo, ahora: now }, cambio))
    await get().cargarProductos()
    await get().cargarMovimientos(productoId)
    const sel = get().productoSeleccionado
    if (sel && sel.id === productoId) set({ productoSeleccionado: get().productos.find(p => p.id === productoId) ?? null })
  },

  cargarMovimientos: async (productoId) => {
    const db = await getDb()
    const rows = await db.select<any[]>(
      `SELECT m.*, p.nombre as producto_nombre FROM movimientos_stock m
       JOIN productos p ON m.producto_id = p.id
       WHERE m.producto_id = ? ORDER BY m.fecha DESC`,
      [productoId]
    )
    set({
      movimientos: rows.map(r => ({
        id: r.id,
        productoId: r.producto_id,
        productoNombre: r.producto_nombre,
        tipo: r.tipo,
        cantidad: r.cantidad,
        motivo: r.motivo ?? null,
        lote: r.lote ?? null,
        serie: r.serie ?? null,
        fecha: r.fecha,
      })),
    })
  },

  obtenerSalidasPorProducto: async (desdeISO) => {
    const db = await getDb()
    const rows = desdeISO
      ? await db.select<any[]>(
          `SELECT producto_id, SUM(cantidad) as total FROM movimientos_stock WHERE tipo='salida' AND fecha >= ? GROUP BY producto_id`,
          [desdeISO]
        )
      : await db.select<any[]>(
          `SELECT producto_id, SUM(cantidad) as total FROM movimientos_stock WHERE tipo='salida' GROUP BY producto_id`
        )
    const map = new Map<number, number>()
    rows.forEach(r => map.set(r.producto_id, Number(r.total)))
    return map
  },

  cargarInformeRentabilidad: async () => {
    const { productos } = get()
    if (productos.length === 0) await get().cargarProductos()
    const lista = get().productos
    const salidas = await get().obtenerSalidasPorProducto()
    const informe: InformeRentabilidad[] = lista.map(p => {
      const unidades = salidas.get(p.id) ?? 0
      const margenUnitario = p.precio - p.precioCosto
      const margenPorcentaje = p.precio > 0 ? (margenUnitario / p.precio) * 100 : 0
      return {
        productoId: p.id,
        productoNombre: p.nombre,
        categoria: p.categoriaNombre,
        precioCosto: p.precioCosto,
        precioVenta: p.precio,
        margenUnitario,
        margenPorcentaje,
        unidadesVendidas: unidades,
        margenAcumulado: porCantidad(margenUnitario, unidades), // centavos (unidades puede ser kg/m)
      }
    })
    set({ informe })
  },
}))
