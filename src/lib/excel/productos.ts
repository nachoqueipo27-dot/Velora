import { getDb } from '../../db'
import { realizarBackup } from '../backup'
import { armarCodigoInterno } from '../codigosInternos'
import { ejecutarScript, entero, fechaSql, textoSql } from '../finanzas/sql'
import { exigirEditar } from '../permisos'
import { registrarActividad } from '../registrarActividad'
import { useSessionStore } from '../../store/sessionStore'
import { useInventarioStore } from '../../store/inventarioStore'
import { useEtiquetasStore } from '../../store/etiquetasStore'
import { permiteDecimales, type UnidadMedida } from '../../types/inventario'
import { aportarCodigos } from '../codigosCompartidos'
import { columnas, type Mapeo } from './campos'
import { leerIva } from './valores'
import { sqlActualizarStock, sqlMovimientoStock, sqlRespaldarStock } from '../../sync/stock'
import type { Tabla } from './leer'
import { ErrorValor, leerCantidad, leerCodigo, leerPrecio, leerTexto, leerUnidad, normalizar } from './valores'

// Importar productos desde Excel (desde 3.4.0). Pasos: analizar (qué pasa con cada fila, sin tocar
// la base) e importar (una sola transacción, con su lote en `importaciones` para poder deshacerla).
// Una fila actualiza un producto si tiene el mismo código de barras o el mismo SKU.

export type EstadoFila = 'nuevo' | 'actualiza' | 'saltea' | 'error'

export interface OpcionesProductos {
  /** Las categorías que no existen se crean (si no, el producto queda sin categoría). */
  crearCategorias: boolean
  /** Qué hacer con los productos que ya existen. */
  existentes: 'precio_stock' | 'precio' | 'nada'
  /** A los nuevos sin código de barras se les genera un código interno 29… */
  generarCodigos: boolean
}

export const OPCIONES_PRODUCTOS: OpcionesProductos = { crearCategorias: true, existentes: 'precio_stock', generarCodigos: false }

export interface FilaProducto {
  numero: number
  estado: EstadoFila
  /** Qué va a pasar ("nuevo producto", "ya existía: precio actualizado") o por qué no se importa. */
  motivo: string
  nombre: string | null
  barras: string | null
  sku: string | null
  precio: number | null
  costo: number | null
  stock: number | null
  minimo: number | null
  categoria: string | null
  unidad: UnidadMedida | null
  descripcion: string | null
  /** 40: alícuota de IVA ('21', '10.5'… o 'exento'). */
  iva: string | null
  /** Producto que se actualiza. */
  productoId: number | null
  /** Cambios sobre el existente. */
  cambios: { precio?: number; costo?: number; stock?: number; agregarCodigo?: string; iva?: string }
}

export interface Analisis {
  filas: FilaProducto[]
  nuevos: number
  actualiza: number
  saltea: number
  errores: number
  /** Categorías que se van a crear. */
  categoriasNuevas: string[]
}

interface Existente { id: number; nombre: string; sku: string; precio: number; costo: number; stock: number; tipo: string; alicuota_iva: string | null }

export interface Contexto {
  productos: Map<number, Existente>
  porCodigo: Map<string, number>
  porSku: Map<string, number>
  porNombre: Set<string>
  categorias: Map<string, { id: number; nombre: string }>
}

/** Lo que hay en el inventario, para comparar. */
export async function contextoProductos(): Promise<Contexto> {
  const db = await getDb()
  const prods = await db.select<{ id: number; nombre: string; codigo_sku: string | null; precio: number; precio_costo: number | null; stock: number | null; tipo: string; alicuota_iva: string | null }[]>(
    `SELECT id, nombre, codigo_sku, precio, precio_costo, stock, tipo, alicuota_iva FROM productos WHERE tipo <> 'libre'`)
  const cods = await db.select<{ codigo: string; producto_id: number }[]>('SELECT codigo, producto_id FROM productos_codigos')
  const cats = await db.select<{ id: number; nombre: string }[]>('SELECT id, nombre FROM categorias')
  const productos = new Map<number, Existente>()
  const porSku = new Map<string, number>()
  const porNombre = new Set<string>()
  for (const p of prods) {
    productos.set(p.id, { id: p.id, nombre: p.nombre, sku: p.codigo_sku ?? '', precio: p.precio ?? 0, costo: p.precio_costo ?? 0, stock: p.stock ?? 0, tipo: p.tipo, alicuota_iva: p.alicuota_iva ?? null })
    if (p.codigo_sku?.trim()) porSku.set(p.codigo_sku.trim().toLowerCase(), p.id)
    porNombre.add(normalizar(p.nombre))
  }
  return {
    productos, porSku, porNombre,
    porCodigo: new Map(cods.map(c => [c.codigo, c.producto_id])),
    categorias: new Map(cats.map(c => [normalizar(c.nombre), c])),
  }
}

const pausa = () => new Promise(r => setTimeout(r, 0))

/** Qué pasa con cada fila. No toca la base. `onAvance(hechas)` cada tanto (para la barra). */
export async function analizarProductos(tabla: Tabla, mapeo: Mapeo, op: OpcionesProductos, ctx: Contexto, onAvance?: (hechas: number) => void): Promise<Analisis> {
  const col = columnas(mapeo)
  const celda = (f: Tabla['filas'][number], campo: string) => (col[campo] === undefined ? undefined : f.celdas[col[campo]])

  // 1. Leer cada fila.
  const filas: FilaProducto[] = []
  for (let i = 0; i < tabla.filas.length; i++) {
    const f = tabla.filas[i]
    const fila: FilaProducto = {
      numero: f.numero, estado: 'nuevo', motivo: '', nombre: null, barras: null, sku: null, precio: null, costo: null,
      stock: null, minimo: null, categoria: null, unidad: null, descripcion: null, iva: null, productoId: null, cambios: {},
    }
    try {
      fila.nombre = leerTexto(celda(f, 'nombre'), 120)
      fila.descripcion = leerTexto(celda(f, 'descripcion'), 500)
      fila.barras = leerCodigo(celda(f, 'barras'))
      fila.sku = leerCodigo(celda(f, 'sku'))
      fila.categoria = leerTexto(celda(f, 'categoria'), 60)
      fila.unidad = leerUnidad(celda(f, 'unidad'))
      fila.precio = leerPrecio(celda(f, 'precio'), 'precio')
      fila.costo = leerPrecio(celda(f, 'costo'), 'costo')
      fila.stock = leerCantidad(celda(f, 'stock'), 'stock')
      fila.minimo = leerCantidad(celda(f, 'minimo'), 'stock mínimo')
      fila.iva = leerIva(celda(f, 'iva'))
      if (fila.barras && /^20\d{6,}$/.test(fila.barras)) throw new ErrorValor(`el código ${fila.barras} empieza con 20: está reservado para la balanza`)
    } catch (e) {
      if (!(e instanceof ErrorValor)) throw e
      fila.estado = 'error'
      fila.motivo = e.message
    }
    filas.push(fila)
    if (i % 500 === 499) { onAvance?.(i + 1); await pausa() }
  }

  // 2. Códigos repetidos dentro del archivo.
  const repetidos = (clave: (x: FilaProducto) => string | null, que: string) => {
    const vistos = new Map<string, number[]>()
    for (const x of filas) { const k = clave(x); if (k) vistos.set(k, [...(vistos.get(k) ?? []), x.numero]) }
    for (const x of filas) {
      const k = clave(x)
      const en = k ? vistos.get(k)! : []
      if (x.estado !== 'error' && en.length > 1) {
        x.estado = 'error'
        x.motivo = `${que} ${k} repetido en el archivo (filas ${en.slice(0, 4).join(', ')}${en.length > 4 ? '…' : ''})`
      }
    }
  }
  repetidos(x => x.barras, 'código')
  repetidos(x => x.sku?.toLowerCase() ?? null, 'SKU')

  // 3. Nuevo, actualiza o se saltea.
  const categoriasNuevas = new Set<string>()
  for (const x of filas) {
    if (x.estado === 'error') continue
    const porBarras = x.barras ? ctx.porCodigo.get(x.barras) ?? null : null
    const porSku = x.sku ? ctx.porSku.get(x.sku.toLowerCase()) ?? null : null
    if (porBarras !== null && porSku !== null && porBarras !== porSku) {
      x.estado = 'error'
      x.motivo = `el código ${x.barras} y el SKU ${x.sku} son de productos distintos`
      continue
    }
    const id = porBarras ?? porSku
    if (id !== null && ctx.productos.has(id)) {
      const p = ctx.productos.get(id)!
      x.productoId = id
      if (op.existentes === 'nada') { x.estado = 'saltea'; x.motivo = `ya existe («${p.nombre}»): no se toca`; continue }
      const partes: string[] = []
      if (x.precio !== null && x.precio !== p.precio) { x.cambios.precio = x.precio; partes.push('precio') }
      if (x.costo !== null && x.costo !== p.costo) { x.cambios.costo = x.costo; partes.push('costo') }
      if (op.existentes === 'precio_stock' && x.stock !== null && p.tipo === 'simple' && x.stock !== p.stock) { x.cambios.stock = x.stock; partes.push('stock') }
      if (x.barras && porBarras === null) { x.cambios.agregarCodigo = x.barras; partes.push('código de barras') }
      if (x.iva !== null && x.iva !== (p.alicuota_iva ?? null)) { x.cambios.iva = x.iva; partes.push('IVA') }
      if (!partes.length) { x.estado = 'saltea'; x.motivo = `ya existe («${p.nombre}»): sin cambios`; continue }
      x.estado = 'actualiza'
      x.motivo = `ya existía («${p.nombre}»): ${partes.join(', ')} ${partes.length === 1 ? 'actualizado' : 'actualizados'}`
      continue
    }
    // Nuevo.
    if (!x.nombre) { x.estado = 'error'; x.motivo = 'sin nombre'; continue }
    if (x.precio === null) { x.estado = 'error'; x.motivo = 'sin precio de venta'; continue }
    const unidad = x.unidad ?? 'unidad'
    if (x.stock !== null && !permiteDecimales(unidad) && !Number.isInteger(x.stock)) {
      x.estado = 'error'; x.motivo = `stock ${x.stock.toLocaleString('es-AR')} con decimales en un producto que se vende por ${unidad}`; continue
    }
    const notas: string[] = []
    if (x.categoria && !ctx.categorias.has(normalizar(x.categoria))) {
      if (op.crearCategorias) { categoriasNuevas.add(x.categoria); notas.push(`categoría nueva «${x.categoria}»`) }
      else notas.push(`sin categoría («${x.categoria}» no existe)`)
    }
    if (!x.barras) notas.push(op.generarCodigos ? 'se genera un código interno 29…' : 'sin código de barras')
    if (ctx.porNombre.has(normalizar(x.nombre))) notas.push('ojo: ya hay un producto con ese nombre')
    x.motivo = ['nuevo producto', ...notas].join(' · ')
  }
  onAvance?.(tabla.filas.length)

  // Una categoría escrita distinto ("Bebidas" y "bebidas") se crea una sola vez.
  const unicas = new Map<string, string>()
  for (const c of categoriasNuevas) if (!unicas.has(normalizar(c))) unicas.set(normalizar(c), c)
  return {
    filas,
    nuevos: filas.filter(f => f.estado === 'nuevo').length,
    actualiza: filas.filter(f => f.estado === 'actualiza').length,
    saltea: filas.filter(f => f.estado === 'saltea').length,
    errores: filas.filter(f => f.estado === 'error').length,
    categoriasNuevas: [...unicas.values()],
  }
}

// ── Importar ─────────────────────────────────────────────────────────────────

export type PasoImportar = 'copia' | 'importando' | 'listo'

export interface ResultadoImportacion { id: number; creados: number; actualizados: number; salteados: number }

const real = (n: number, que: string) => {
  if (typeof n !== 'number' || !Number.isFinite(n)) throw new Error(`Dato inválido (${que}).`)
  return String(n)
}

/** ID del lote que se está creando (la fila recién insertada en `importaciones`). */
export const LOTE = '(SELECT MAX(id) FROM importaciones)'

export const usuarioActual = () => useSessionStore.getState().usuario?.nombre ?? 'Sistema'

/** Correlativo de los códigos internos (codigosInternos.ts), para generarlos de a muchos. */
async function reservarCodigos(cantidad: number, usados: Set<string>): Promise<{ codigos: string[]; ultimo: number }> {
  const db = await getDb()
  const f = await db.select<{ valor: string }[]>(`SELECT valor FROM configuracion WHERE clave = 'ultimo_codigo_interno'`)
  let n = Number(f[0]?.valor ?? 0) || 0
  const codigos: string[] = []
  while (codigos.length < cantidad) {
    n++
    const c = armarCodigoInterno(n)
    if (!usados.has(c)) codigos.push(c)
  }
  return { codigos, ultimo: n }
}

/**
 * Importa las filas nuevas y las que actualizan, en una sola transacción, después de una copia
 * de seguridad. Devuelve el lote. `onPaso` avisa en qué paso va.
 */
export async function importarProductos(analisis: Analisis, op: OpcionesProductos, archivo: string, ctx: Contexto,
  onPaso?: (p: PasoImportar) => void): Promise<ResultadoImportacion> {
  exigirEditar('inventario')
  const nuevos = analisis.filas.filter(f => f.estado === 'nuevo')
  const cambian = analisis.filas.filter(f => f.estado === 'actualiza')
  if (!nuevos.length && !cambian.length) throw new Error('No hay filas para importar.')

  onPaso?.('copia')
  if (!(await realizarBackup('pre_operacion'))) {
    throw new Error('No se pudo hacer la copia de seguridad antes de importar. No se cambió nada: probá de nuevo.')
  }
  onPaso?.('importando')

  const db = await getDb()
  const ahora = new Date().toISOString()
  const quien = usuarioActual()
  const motivo = `Importación desde Excel (${archivo})`
  const sinCodigo = op.generarCodigos ? nuevos.filter(f => !f.barras).length : 0
  const reserva = sinCodigo ? await reservarCodigos(sinCodigo, new Set(ctx.porCodigo.keys())) : null
  let siguiente = 0

  const s: string[] = [
    `INSERT INTO importaciones (tipo, archivo, creados, actualizados, salteados, usuario, creado_en)
     VALUES ('productos', ${textoSql(archivo)}, ${nuevos.length}, ${cambian.length}, ${analisis.filas.length - nuevos.length - cambian.length}, ${textoSql(quien)}, ${fechaSql(ahora)});`,
  ]
  const item = (entidad: string, id: string, accion: 'creado' | 'actualizado', antes: object | null = null) =>
    `INSERT INTO importaciones_items (importacion_id, entidad, entidad_id, accion, antes) VALUES (${LOTE}, '${entidad}', ${id}, '${accion}', ${textoSql(antes ? JSON.stringify(antes) : null)});`

  // Categorías nuevas.
  const catId = new Map<string, string>()
  for (const [k, c] of ctx.categorias) catId.set(k, String(entero(c.id, 'categoría')))
  if (op.crearCategorias) {
    for (const nombre of analisis.categoriasNuevas) {
      s.push(`INSERT INTO categorias (nombre, creado_en) VALUES (${textoSql(nombre)}, ${fechaSql(ahora)});`, item('categoria', 'last_insert_rowid()', 'creado'))
      catId.set(normalizar(nombre), `(SELECT id FROM categorias WHERE nombre = ${textoSql(nombre)})`)
    }
  }

  // Nuevos.
  for (const f of nuevos) {
    const unidad = f.unidad ?? 'unidad'
    const codigo = f.barras ?? (reserva ? reserva.codigos[siguiente++] : null)
    const cat = f.categoria ? catId.get(normalizar(f.categoria)) ?? 'NULL' : 'NULL'
    s.push(
      `INSERT INTO productos (nombre, tipo, descripcion, categoria_id, precio, precio_costo, moneda_costo, codigo_sku, stock, stock_minimo,
         imagen, trazabilidad, unidad_medida, activo, borrador, creado_en, actualizado_en, alicuota_iva)
       VALUES (${textoSql(f.nombre)}, 'simple', ${textoSql(f.descripcion ?? '')}, ${cat}, ${entero(f.precio, 'precio')}, ${entero(f.costo ?? 0, 'costo')}, 'ARS',
         ${textoSql(f.sku ?? '')}, ${real(f.stock ?? 0, 'stock')}, ${entero(Math.round(f.minimo ?? 0), 'mínimo')}, NULL, 'ninguna', ${textoSql(unidad)}, 1, 0,
         ${fechaSql(ahora)}, ${fechaSql(ahora)}, ${textoSql(f.iva)});`,
      item('producto', 'last_insert_rowid()', 'creado'),
    )
    if (codigo) {
      s.push(`INSERT INTO productos_codigos (producto_id, codigo, tipo, unidades_por_pack, creado_en)
        VALUES ((SELECT entidad_id FROM importaciones_items WHERE id = last_insert_rowid()), ${textoSql(codigo)}, 'unidad', 1, ${fechaSql(ahora)});`)
    }
    // Multi-local: el stock con que nace queda respaldado por un movimiento (con 1 PC no hace nada).
    if (f.stock) s.push(sqlRespaldarStock('(SELECT MAX(id) FROM productos)', 'Stock inicial', ahora), ...sqlActualizarStock('(SELECT MAX(id) FROM productos)', { suma: 0 }, ahora))
  }

  // Los que cambian: se guardan los valores de antes para poder deshacer.
  const conPrecioNuevo: number[] = []
  for (const f of cambian) {
    const p = ctx.productos.get(f.productoId!)!
    const id = entero(p.id, 'producto')
    const set: string[] = []
    const antes: Record<string, number> = {}
    if (f.cambios.precio !== undefined) {
      set.push(`precio = ${entero(f.cambios.precio, 'precio')}`); antes.precio = p.precio; conPrecioNuevo.push(id)
      const pct = p.precio > 0 ? Math.round(((f.cambios.precio - p.precio) / p.precio) * 10000) / 100 : 'NULL'
      s.push(`INSERT INTO historial_precios (producto_id, precio_anterior, precio_nuevo, porcentaje, motivo, tipo, aplicado_por, fecha, creado_en)
        VALUES (${id}, ${entero(p.precio, 'precio')}, ${f.cambios.precio}, ${pct}, ${textoSql(motivo)}, 'precio', ${textoSql(quien)}, ${fechaSql(ahora)}, ${fechaSql(ahora)});`)
    }
    if (f.cambios.costo !== undefined) {
      set.push(`precio_costo = ${entero(f.cambios.costo, 'costo')}`); antes.costo = p.costo
      s.push(`INSERT INTO historial_precios (producto_id, precio_anterior, precio_nuevo, porcentaje, motivo, tipo, aplicado_por, fecha, creado_en)
        VALUES (${id}, ${entero(p.costo, 'costo')}, ${f.cambios.costo}, NULL, ${textoSql(motivo)}, 'costo', ${textoSql(quien)}, ${fechaSql(ahora)}, ${fechaSql(ahora)});`)
    }
    if (f.cambios.stock !== undefined) {
      // El movimiento y el stock juntos (sync/stock): con 1 PC queda en el valor del Excel, como antes.
      const v = Number(real(f.cambios.stock, 'stock')); antes.stock = p.stock
      s.push(...sqlMovimientoStock({ productoId: id, tipo: 'ajuste', cantidad: v, motivo, ahora }, { fija: v }))
    }
    if (set.length || antes.stock !== undefined) {
      if (!set.length) set.push(`actualizado_en = ${fechaSql(ahora)}`)
      s.push(`UPDATE productos SET ${set.join(', ')}, actualizado_en = ${fechaSql(ahora)} WHERE id = ${id};`, item('producto', String(id), 'actualizado', antes))
    }
    // 40: la alícuota de IVA (no se deshace con la importación: es un dato fiscal).
    if (f.cambios.iva !== undefined) {
      s.push(`UPDATE productos SET alicuota_iva = ${textoSql(f.cambios.iva)} WHERE id = ${id};`)
    }
    if (f.cambios.agregarCodigo) {
      s.push(`INSERT INTO productos_codigos (producto_id, codigo, tipo, unidades_por_pack, creado_en) VALUES (${id}, ${textoSql(f.cambios.agregarCodigo)}, 'unidad', 1, ${fechaSql(ahora)});`,
        item('codigo', 'last_insert_rowid()', 'creado'))
    }
  }
  if (reserva) {
    s.push(`INSERT INTO configuracion (clave, valor) VALUES ('ultimo_codigo_interno', '${reserva.ultimo}') ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor;`)
  }

  await ejecutarScript(db, s)
  const lote = await db.select<{ id: number }[]>('SELECT MAX(id) AS id FROM importaciones')
  const r: ResultadoImportacion = { id: lote[0]?.id ?? 0, creados: nuevos.length, actualizados: cambian.length, salteados: analisis.filas.length - nuevos.length - cambian.length }
  await registrarActividad({
    modulo: 'Inventario', accion: 'Importó productos desde Excel', entidadTipo: 'importacion', entidadId: r.id,
    detalle: `${archivo}: ${r.creados} nuevos, ${r.actualizados} actualizados, ${r.salteados} salteados`,
  })
  await useInventarioStore.getState().cargarProductos()
  await useInventarioStore.getState().cargarCategorias()
  if (conPrecioNuevo.length) await useEtiquetasStore.getState().registrarCambioPrecio(conPrecioNuevo).catch(e => console.error('etiquetas', e))
  // Base compartida: solo código y nombre de los productos nuevos con código de fabricante.
  aportarCodigos(nuevos.filter(f => f.barras && f.nombre).map(f => ({ codigo: f.barras!, nombre: f.nombre! })))
  onPaso?.('listo')
  return r
}
