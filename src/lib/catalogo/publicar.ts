import { getDb } from '../../db'
import { entero } from '../finanzas/sql'
import { exigirEditar } from '../permisos'
import { registrarActividad } from '../registrarActividad'
import { uidsDe } from '../uids'
import { leerInfoCajas } from '../miCaja'
import { esMultilocal } from '../alcance'
import { stockDeTodosLosLocales } from '../traspasos'
import { listarPromociones, usePromosStore, vigente, type Promocion } from '../promociones'
import { precioEnLista, useListasPrecio } from '../listasPrecio'
import { esPublicador, mensajeError, ErrorReservas } from '../agenda/reservasOnline'
import { useInventarioStore } from '../../store/inventarioStore'
import { ETIQUETAS, etiquetasDe } from '../gastronomia/opciones'
import { estacionesDeCategorias } from '../gastronomia/estaciones'
import {
  SQL_EN_CARTA, armarMods, diaCarta, horarioDeCategoria, leerGuardadoCarta, publicarAgotadosAhora, useCartaOnline, type Horario,
} from '../gastronomia/cartaOnline'
import { categoriasConFoto, guardarEnEstaPC, guardarPublicada, leerPublicada, productosConFoto, restaurarPublicada, type CategoriaOnline, type ExtraProducto, type FotoCarta } from '../gastronomia/borrador'
import {
  TODO_CATALOGO, cambiarGuardadoCatalogo, completarCatalogo, completarMayorista, estadoCatalogo, guardarCatalogoRemoto, leerGuardadoCatalogo,
  publicarRemoto, subirImagenCatalogo, useCatalogoOnline, type GuardadoCatalogo, type LocalCatalogo, type ParteCatalogo,
} from './catalogoOnline'

// Publicar el catálogo online (51): arma lo que ven los clientes y lo manda a Supabase (catalogo-pc
// → publicar). Cada lista que va REEMPLAZA a la anterior. NUNCA costos, proveedores ni datos de
// clientes: solo categorías, productos (con foto, precio y stock disponible), promociones vigentes,
// cupones sin usar y, con el mayorista activo, las listas de precios.
//
// armarProductosOnline() es la ÚNICA que arma los productos para Supabase, para el catálogo y para
// la Carta (54): con el catálogo activo van los de siempre (`en_catalogo`); con la carta activa,
// los de las categorías que están en la carta (`en_carta`, con su nombre en inglés, etiquetas,
// sector —58: el uid de la estación de su categoría—, grupos de opciones y `destacado` = sugerido hoy). Un producto puede estar en los dos.
// La carta no publica productos por su cuenta (porque `productos` reemplaza la lista entera).
// Después de cada publicación de productos con la carta activa, se manda lo agotado (carta-pc
// agotados): `publicar` vuelve a dejar todo sin agotar.
// 61: lo de la carta va siempre con lo último que se publicó desde el editor (borrador.ts); lo editado y
// sin publicar no sale. Lo vivo (stock, vendidos, agotado, sugerido y todo el catálogo) va como está ahora.
//
// Cuándo: todo junto al guardar la pantalla, al abrir la app y todos los días a las 00:05; los
// productos a los 30 s de un cambio en el inventario (precio, categoría, producto); y cada 5 minutos
// lo que haya cambiado (por el stock). De cada parte se guarda la huella de lo publicado: si no
// cambió, no se manda. Una publicación a la vez (lo que se pide mientras tanto se junta).
// Multi-local: publica cada local con su PC; si hay varias en el mismo local, la de Reservas
// (esPublicador: la caja de número más bajo).

/** Límite de Supabase. Si hay más, van los más vendidos y la pantalla avisa. */
export const MAX_PRODUCTOS = 20_000
const MAX_LISTAS_PRECIOS = 100_000
const MAX_CUPONES = 500
const MAX_PROMOS = 300

export interface ProductoOnline {
  uid: string
  nombre: string
  descripcion: string | null
  categoria_uid: string | null
  /** Centavos. */
  precio: number
  fotos: string[]
  destacado: number | null
  /** El disponible de este local (null = no controla stock). */
  stock: number | null
  stock_otros: { local: string; cantidad: number }[] | null
  vendidos: number
  alta: string | null
  codigo_barras: string | null
  unidad: string | null
  orden: number
  en_catalogo: boolean
  /** 54: está en la carta online. Los de la carta llevan además lo que sigue. */
  en_carta: boolean
  nombre_en?: string | null
  descripcion_en?: string | null
  /** sin_tacc, veggie, sin_lactosa; 61: vegano (que también va como veggie) y picante. */
  etiquetas?: string[]
  /** 58: el uid de la estación de su categoría (sin categoría, cocina). */
  sector?: string
  /** Uids de sus grupos de opciones, en orden. */
  grupos?: string[]
}

/** Qué está activo: el catálogo y la carta. */
export interface QuienPublica { catalogo: boolean; carta: boolean }

const fechaLocal = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const redondear3 = (n: number) => Math.round(n * 1000) / 1000

/** id → uid (completa los que falten). */
async function mapaUids(tabla: string, ids: number[]): Promise<Map<number, string>> {
  const db = await getDb()
  const m = new Map<number, string>()
  const unicos = [...new Set(ids.filter(n => Number.isInteger(n)))]
  for (let i = 0; i < unicos.length; i += 500) {
    const parte = unicos.slice(i, i + 500)
    await uidsDe(db, tabla, parte)
    const f = await db.select<{ id: number; uid: string }[]>(`SELECT id, uid FROM ${tabla} WHERE id IN (${parte.map(x => entero(x, 'id')).join(', ')})`)
    for (const x of f) m.set(x.id, x.uid)
  }
  return m
}

async function huellaDe(v: unknown): Promise<string> {
  const bytes = new TextEncoder().encode(typeof v === 'string' ? v : JSON.stringify(v))
  const h = await crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(h).slice(0, 16), b => b.toString(16).padStart(2, '0')).join('')
}

/** Los productos que se publican (sin las fotos): activos, no borrador, no servicios, con la categoría prendida. */
export const SQL_PUBLICABLES = `
  FROM productos p LEFT JOIN categorias c ON c.id = p.categoria_id
  WHERE COALESCE(p.activo, 1) = 1 AND COALESCE(p.borrador, 0) = 0 AND p.tipo <> 'servicio'
    AND COALESCE(p.en_catalogo, 1) = 1 AND (c.id IS NULL OR COALESCE(c.en_catalogo, 1) = 1)`

// ── Fotos ────────────────────────────────────────────────────────────────────

/** Huella de la imagen de cada producto en esta sesión (para no volver a leerla si no cambió). */
const huellasImagen = new Map<number, { firma: string; huella: string }>()

/** La imagen (data URL) pasada a WebP de 1200 px como máximo, calidad 0,85. */
async function aWebp(dataUrl: string, max = 1200, calidad = 0.85): Promise<Blob> {
  const blob = await (await fetch(dataUrl)).blob()
  const bmp = await createImageBitmap(blob)
  const k = Math.min(1, max / Math.max(bmp.width, bmp.height))
  const lienzo = document.createElement('canvas')
  lienzo.width = Math.max(1, Math.round(bmp.width * k)); lienzo.height = Math.max(1, Math.round(bmp.height * k))
  const ctx = lienzo.getContext('2d')
  if (!ctx) throw new Error('No se pudo preparar la foto.')
  ctx.drawImage(bmp, 0, 0, lienzo.width, lienzo.height)
  bmp.close()
  const r = await new Promise<Blob | null>(res => lienzo.toBlob(res, 'image/webp', calidad))
  if (!r) throw new Error('No se pudo preparar la foto.')
  return r
}

const colaFotos: { id: number; huella: string }[] = []
const enCola = new Set<string>()
/** Las que fallaron en esta sesión (imagen dañada): no se reintentan hasta reabrir. */
const fallidas = new Set<string>()
let trabajando = 0

function encolarFotos(p: { id: number; huella: string }[]): void {
  for (const f of p) {
    if (enCola.has(f.huella) || fallidas.has(f.huella)) continue
    enCola.add(f.huella)
    colaFotos.push(f)
  }
  useCatalogoOnline.setState({ fotosPendientes: enCola.size })
  while (trabajando < 3 && colaFotos.length) void subirFotos()
}

/** Sube fotos de a una (corren 3 a la vez). Al terminar, vuelve a publicar los productos con sus fotos. */
async function subirFotos(): Promise<void> {
  trabajando++
  let subio = false
  try {
    const db = await getDb()
    while (colaFotos.length) {
      const f = colaFotos.shift()!
      try {
        const [p] = await db.select<{ imagen: string | null }[]>('SELECT imagen FROM productos WHERE id = ?', [f.id])
        if (!p?.imagen || (await huellaDe(p.imagen)) !== f.huella) continue // cambió mientras tanto: va en la próxima
        const url = await subirImagenCatalogo('producto', await aWebp(p.imagen))
        await db.execute('INSERT INTO fotos_online (producto_id, huella, url, subida_en) VALUES (?, ?, ?, ?)', [f.id, f.huella, url, new Date().toISOString()])
        await db.execute('DELETE FROM fotos_online WHERE producto_id = ? AND huella <> ?', [f.id, f.huella])
        subio = true
      } catch (e) {
        // Sin conexión: se reintenta en la próxima publicación. Otra cosa (imagen dañada): no en esta sesión.
        if (!(e instanceof ErrorReservas)) fallidas.add(f.huella)
        else if (e.codigo === 'sin_conexion') { colaFotos.length = 0; enCola.clear() }
      } finally {
        enCola.delete(f.huella)
        useCatalogoOnline.setState({ fotosPendientes: enCola.size })
      }
    }
  } finally {
    trabajando--
    if (subio && trabajando === 0) publicarCatalogoPronto(['productos'], 2_000)
  }
}

/** Las fotos que ya se subieron: huella → url. */
async function fotosSubidas(): Promise<Map<string, string>> {
  const db = await getDb()
  return new Map((await db.select<{ huella: string; url: string }[]>('SELECT huella, url FROM fotos_online')).map(f => [f.huella, f.url]))
}

/** La url de la foto de cada producto (las que ya se subieron) y su huella; las que faltan quedan en la cola. */
async function fotosDe(filas: { id: number; img_len: number | null; actualizado_en: string | null }[], subir: (id: number) => boolean): Promise<{ urls: Map<number, string>; huellas: Map<number, string> }> {
  const db = await getDb()
  const conImagen = filas.filter(f => (f.img_len ?? 0) > 0)
  const leer: number[] = []
  const huellas = new Map<number, string>()
  for (const f of conImagen) {
    const firma = `${f.actualizado_en ?? ''}|${f.img_len}`
    const c = huellasImagen.get(f.id)
    if (c && c.firma === firma) huellas.set(f.id, c.huella)
    else leer.push(f.id)
  }
  for (let i = 0; i < leer.length; i += 40) {
    const parte = leer.slice(i, i + 40)
    const imgs = await db.select<{ id: number; imagen: string; actualizado_en: string | null }[]>(
      `SELECT id, imagen, actualizado_en FROM productos WHERE id IN (${parte.map(x => entero(x, 'producto')).join(', ')}) AND imagen IS NOT NULL`)
    for (const x of imgs) {
      const h = await huellaDe(x.imagen)
      huellasImagen.set(x.id, { firma: `${x.actualizado_en ?? ''}|${x.imagen.length}`, huella: h })
      huellas.set(x.id, h)
    }
  }
  const subidas = await fotosSubidas()
  const res = new Map<number, string>()
  const faltan: { id: number; huella: string }[] = []
  for (const [id, h] of huellas) {
    const url = subidas.get(h)
    if (url) res.set(id, url)
    else if (subir(id)) faltan.push({ id, huella: h })
  }
  if (faltan.length) encolarFotos(faltan)
  return { urls: res, huellas }
}

/** 61: sube ya las fotos que les faltan a los platos que se van a publicar. Lanza si no hay conexión. */
async function subirFotosDePlatos(foto: FotoCarta): Promise<void> {
  const db = await getDb()
  const subidas = await fotosSubidas()
  for (const x of foto.platos) {
    if (!x.img || subidas.has(x.img) || fallidas.has(x.img)) continue
    const [p] = await db.select<{ id: number; imagen: string | null }[]>('SELECT id, imagen FROM productos WHERE uid = ?', [x.p.uid])
    if (!p?.imagen || (await huellaDe(p.imagen)) !== x.img) continue
    let webp: Blob
    try { webp = await aWebp(p.imagen) } catch { fallidas.add(x.img); continue } // imagen dañada: va sin foto
    const url = await subirImagenCatalogo('producto', webp)
    await db.execute('INSERT INTO fotos_online (producto_id, huella, url, subida_en) VALUES (?, ?, ?, ?)', [p.id, x.img, url, new Date().toISOString()])
    await db.execute('DELETE FROM fotos_online WHERE producto_id = ? AND huella <> ?', [p.id, x.img])
    subidas.set(x.img, url)
  }
}

// ── Armar ────────────────────────────────────────────────────────────────────

interface Armado { productos: ProductoOnline[]; recortados: number; ids: Map<string, number>; extra: Map<string, ExtraProducto> }

async function armarProductos(subirFotosQueFaltan: boolean, quien: QuienPublica): Promise<Armado> {
  const db = await getDb()
  const todas = await db.select<{
    id: number; nombre: string; tipo: string; descripcion: string | null; descripcion_online: string | null; categoria_id: number | null
    precio: number; stock: number | null; stock_seguridad_online: number | null; destacado_online: number | null; creado_en: string | null
    actualizado_en: string | null; unidad_medida: string | null; codigo_barras: string | null; img_len: number | null
    cat_ok: number; carta_ok: number; nombre_en: string | null; descripcion_en: string | null; etiquetas_online: string | null
    sugerido_hoy: number | null; sugerido_fecha: string | null; orden_carta: number | null; controla_stock: number | null
  }[]>(`SELECT p.id, p.nombre, p.tipo, p.descripcion, p.descripcion_online, p.categoria_id, p.precio, p.stock, p.stock_seguridad_online,
          p.destacado_online, p.creado_en, p.actualizado_en, p.unidad_medida, p.codigo_barras, LENGTH(p.imagen) AS img_len,
          CASE WHEN COALESCE(p.en_catalogo, 1) = 1 AND (c.id IS NULL OR COALESCE(c.en_catalogo, 1) = 1) THEN 1 ELSE 0 END AS cat_ok,
          CASE WHEN ${SQL_EN_CARTA} THEN 1 ELSE 0 END AS carta_ok,
          p.nombre_en, p.descripcion_en, p.etiquetas_online, p.sugerido_hoy, p.sugerido_fecha, p.orden_carta, p.controla_stock
     FROM productos p LEFT JOIN categorias c ON c.id = p.categoria_id
    WHERE COALESCE(p.activo, 1) = 1 AND COALESCE(p.borrador, 0) = 0 AND p.tipo <> 'servicio'`)
  const enCatalogo = (f: { cat_ok: number }) => quien.catalogo && f.cat_ok === 1
  const enCarta = (f: { carta_ok: number }) => quien.carta && f.carta_ok === 1
  const filas = todas.filter(f => enCatalogo(f) || enCarta(f))

  // Vendidos en los últimos 30 días (para "Más vendidos" y para el límite).
  const desde = new Date(Date.now() - 30 * 86_400_000).toISOString()
  const vendidos = new Map((await db.select<{ producto_id: number; n: number }[]>(
    `SELECT i.producto_id, SUM(i.cantidad) AS n FROM items_venta_pos i JOIN ventas_pos v ON v.id = i.venta_id
      WHERE v.fecha >= ? AND i.tipo_item <> 'servicio' GROUP BY i.producto_id`, [desde])).map(f => [f.producto_id, Number(f.n) || 0]))

  // Límite: los más vendidos.
  let elegidas = filas
  let recortados = 0
  if (filas.length > MAX_PRODUCTOS) {
    elegidas = [...filas].sort((a, b) => (vendidos.get(b.id) ?? 0) - (vendidos.get(a.id) ?? 0)).slice(0, MAX_PRODUCTOS)
    recortados = filas.length - MAX_PRODUCTOS
  }

  const ids = elegidas.map(f => f.id)
  const uidProd = await mapaUids('productos', ids)
  const uidCat = await mapaUids('categorias', elegidas.map(f => f.categoria_id).filter((x): x is number => x != null))

  // El primer código de barras de cada producto.
  const codigos = new Map<number, string>()
  for (const c of await db.select<{ producto_id: number; codigo: string }[]>('SELECT producto_id, codigo FROM productos_codigos ORDER BY id')) {
    if (!codigos.has(c.producto_id)) codigos.set(c.producto_id, c.codigo)
  }

  // Conjuntos: alcanzan para tantos como el componente que menos alcanza.
  const comps = await db.select<{ conjunto_id: number; componente_id: number; cantidad: number }[]>('SELECT conjunto_id, componente_id, cantidad FROM conjunto_componentes')
  const stockDe = new Map((await db.select<{ id: number; stock: number | null }[]>('SELECT id, stock FROM productos')).map(f => [f.id, Number(f.stock) || 0]))
  const porConjunto = new Map<number, { componente_id: number; cantidad: number }[]>()
  for (const c of comps) porConjunto.set(c.conjunto_id, [...(porConjunto.get(c.conjunto_id) ?? []), c])
  const stockConjunto = (id: number): number => {
    const cs = porConjunto.get(id) ?? []
    if (!cs.length) return 0
    return Math.max(0, Math.min(...cs.map(c => c.cantidad > 0 ? Math.floor((stockDe.get(c.componente_id) ?? 0) / c.cantidad + 1e-9) : Infinity)))
  }

  // Multi-local: lo que hay en los otros locales.
  const info = await leerInfoCajas()
  const multi = esMultilocal(info)
  const otros = multi ? await stockDeTodosLosLocales() : null
  const nombreLocal = (id: string) => info.locales.find(l => l.id === id)?.nombre ?? 'Otro local'

  // Las del catálogo se suben solas; las de los platos que están solo en la carta, al publicarla (61).
  const delCatalogo = new Set(elegidas.filter(enCatalogo).map(f => f.id))
  const { urls: fotos, huellas } = await fotosDe(elegidas, id => subirFotosQueFaltan && delCatalogo.has(id))

  // 54: los grupos de opciones de los platos de la carta, en orden.
  const deCarta = elegidas.filter(enCarta)
  const gruposDe = new Map<number, string[]>()
  if (deCarta.length) {
    const pg = await db.select<{ producto_id: number; grupo_id: number }[]>(
      `SELECT producto_id, grupo_id FROM producto_opciones_grupos WHERE producto_id IN (${deCarta.map(f => entero(f.id, 'producto')).join(', ')}) ORDER BY producto_id, orden, id`)
    const uidGrupo = await mapaUids('opciones_grupos', pg.map(x => x.grupo_id))
    for (const x of pg) {
      const u = uidGrupo.get(x.grupo_id)
      if (u && !(gruposDe.get(x.producto_id) ?? []).includes(u)) gruposDe.set(x.producto_id, [...(gruposDe.get(x.producto_id) ?? []), u])
    }
  }
  const hoy = diaCarta()
  // 58: cada plato sale por la estación de su categoría.
  const estacionDe = deCarta.length ? await estacionesDeCategorias() : () => 'cocina'
  // 61: el lugar de cada plato en su categoría, solo en las que se ordenaron a mano (en las demás, 0).
  const ordenDe = new Map<number, number>()
  const ordenadas = new Set(deCarta.filter(f => f.orden_carta != null).map(f => f.categoria_id))
  const cuantos = new Map<number | null, number>()
  for (const f of [...deCarta].sort((a, b) => (a.orden_carta ?? Infinity) - (b.orden_carta ?? Infinity) || a.id - b.id)) {
    if (!ordenadas.has(f.categoria_id)) continue
    const n = cuantos.get(f.categoria_id) ?? 0
    ordenDe.set(f.id, n); cuantos.set(f.categoria_id, n + 1)
  }

  const productos: ProductoOnline[] = []
  const extra = new Map<string, ExtraProducto>()
  const mapaIds = new Map<string, number>()
  for (const f of elegidas) {
    const uid = uidProd.get(f.id)
    if (!uid) continue
    mapaIds.set(uid, f.id)
    const seguridad = Number(f.stock_seguridad_online) || 0
    // 61: lo que no controla stock va sin stock (null), como un paquete.
    const stock = f.tipo === 'paquete' || f.controla_stock === 0 ? null
      : f.tipo === 'conjunto' ? Math.max(0, stockConjunto(f.id) - seguridad)
      : Math.max(0, redondear3((Number(f.stock) || 0) - seguridad))
    const stockOtros = otros && f.controla_stock !== 0 && f.tipo !== 'conjunto' && f.tipo !== 'paquete'
      ? Object.entries(otros.get(f.id)?.porLocal ?? {}).filter(([loc, n]) => loc !== info.localId && n > 0).map(([loc, n]) => ({ local: nombreLocal(loc), cantidad: n }))
      : null
    const foto = fotos.get(f.id)
    const catalogo = enCatalogo(f), carta = enCarta(f)
    const etiquetas = etiquetasDe(f.etiquetas_online)
    const sugerido = f.carta_ok === 1 && f.sugerido_hoy != null && f.sugerido_fecha === hoy ? f.sugerido_hoy : null
    extra.set(uid, { img: huellas.get(f.id) ?? null, destacado: f.destacado_online ?? null, sugerido })
    productos.push({
      uid,
      nombre: f.nombre.trim().slice(0, 120) || 'Producto',
      descripcion: (f.descripcion_online?.trim() || f.descripcion?.trim() || null)?.slice(0, 1000) ?? null,
      categoria_uid: f.categoria_id != null ? uidCat.get(f.categoria_id) ?? null : null,
      precio: Math.max(0, Math.round(Number(f.precio) || 0)),
      fotos: foto ? [foto] : [],
      // En la carta, `destacado` es "Sugerencias del día" (si también está en el catálogo, usa el mismo).
      destacado: carta ? sugerido : f.destacado_online ?? null,
      // La carta no controla stock: los que están solo en la carta van sin stock.
      stock: catalogo ? stock : null,
      stock_otros: stockOtros && stockOtros.length ? stockOtros : null,
      vendidos: Math.round(vendidos.get(f.id) ?? 0),
      alta: f.creado_en ?? null,
      codigo_barras: codigos.get(f.id) ?? (f.codigo_barras?.trim() || null),
      unidad: f.unidad_medida && f.unidad_medida !== 'unidad' ? f.unidad_medida : null,
      orden: carta ? ordenDe.get(f.id) ?? 0 : 0,
      en_catalogo: catalogo,
      en_carta: carta,
      ...(carta ? {
        nombre_en: f.nombre_en?.trim().slice(0, 120) || null,
        descripcion_en: f.descripcion_en?.trim().slice(0, 1000) || null,
        // Un plato vegano también es vegetariano: el filtro de la carta los encuentra a los dos.
        etiquetas: ETIQUETAS.filter(e => etiquetas[e.id] || (e.id === 'veggie' && etiquetas.vegano)).map(e => e.id),
        sector: estacionDe(f.categoria_id),
        grupos: gruposDe.get(f.id) ?? [],
      } : {}),
    })
  }
  return { productos, recortados, ids: mapaIds, extra }
}

/** Qué está activo ahora (el catálogo y la carta, como los guardó esta PC). */
async function quienPublica(): Promise<QuienPublica> {
  const [g, c] = await Promise.all([leerGuardadoCatalogo(), leerGuardadoCarta()])
  return { catalogo: g.activo, carta: c.activa }
}

/**
 * Los productos que se publican, listos para Supabase. ÚNICA función que los arma (ver arriba).
 * Sin `quien`, según lo que está activo en esta PC.
 */
export async function armarProductosOnline(quien?: QuienPublica): Promise<ProductoOnline[]> {
  return (await armarProductos(false, quien ?? await quienPublica())).productos
}

const turnosDe = (j: string | null): string[] => { try { const v = j ? JSON.parse(j) : []; return Array.isArray(v) ? v.map(String) : [] } catch { return [] } }

/**
 * Todas las categorías, en orden alfabético (61: con la carta activa, en el orden que se les puso en el
 * editor). Con la carta activa, las de la carta llevan `en_carta` y su `horario` (la unión de sus turnos;
 * null = siempre).
 */
export async function armarCategorias(quien?: QuienPublica): Promise<CategoriaOnline[]> {
  const q = quien ?? await quienPublica()
  const carta = await leerGuardadoCarta()
  const db = await getDb()
  const cats = await db.select<{ id: number; nombre: string; nombre_en: string | null; en_catalogo: number | null; en_carta: number | null; turnos_carta: string | null }[]>(
    `SELECT id, nombre, nombre_en, en_catalogo, en_carta, turnos_carta FROM categorias ORDER BY ${q.carta ? 'orden_carta IS NULL, orden_carta, ' : ''}nombre COLLATE NOCASE`)
  const uids = await mapaUids('categorias', cats.map(c => c.id))
  return cats.filter(c => uids.has(c.id)).map((c, i) => {
    const enCarta = q.carta && c.en_carta === 1
    const horario: Horario[] | null = enCarta ? horarioDeCategoria(turnosDe(c.turnos_carta), carta.turnos, carta.porHorario) : null
    const en = enCarta ? c.nombre_en?.trim().slice(0, 120) : ''
    return { uid: uids.get(c.id)!, nombre: c.nombre.slice(0, 120), ...(en ? { nombre_en: en } : {}), orden: i, en_catalogo: c.en_catalogo !== 0, en_carta: enCarta, horario }
  })
}

/** 61: cómo está la carta ahora en esta PC (el borrador), con el formato de lo publicado. */
export async function armarFoto(): Promise<FotoCarta> {
  const db = await getDb()
  const solo: QuienPublica = { catalogo: false, carta: true }
  const armado = await armarProductos(false, solo)
  const cats = (await armarCategorias(solo)).filter(c => c.en_carta)
  const filas = new Map((await db.select<{ id: number; uid: string; turnos_carta: string | null; orden_carta: number | null }[]>(
    'SELECT id, uid, turnos_carta, orden_carta FROM categorias WHERE en_carta = 1')).map(f => [f.uid, f]))
  const estacionDe = await estacionesDeCategorias()
  const ahora = new Date().toISOString()
  return {
    en: ahora, act: ahora, ordenCats: [...filas.values()].some(f => f.orden_carta != null),
    categorias: cats.map(c => ({
      uid: c.uid, nombre: c.nombre, nombre_en: c.nombre_en ?? null, orden: c.orden, turnos: turnosDe(filas.get(c.uid)?.turnos_carta ?? null), estacion: estacionDe(filas.get(c.uid)?.id),
    })),
    platos: armado.productos.map(p => ({ p, img: armado.extra.get(p.uid)?.img ?? null })),
    mods: await armarMods(),
  }
}

/**
 * 61: lo último publicado. La primera vez con esta versión, si la carta ya estaba publicada, es como está
 * ahora (hasta acá se publicaba todo solo). null = nunca se publicó.
 */
export async function asegurarPublicada(): Promise<FotoCarta | null> {
  const f = await leerPublicada()
  if (f || !(await leerGuardadoCarta()).activa) return f
  const nueva = await armarFoto()
  if (await esPublicador()) { await guardarPublicada(nueva); return nueva }
  // En las otras cajas del local es solo una base para comparar: cuando llegue la de la que publica, vale esa.
  const base = { ...nueva, act: '' }
  await guardarEnEstaPC(base)
  return base
}

/** Las promociones vigentes hoy (sin las de medio de pago). */
async function armarPromos(ahora = new Date()) {
  const todas = (await listarPromociones()).filter(p => vigente(p, ahora) && p.tipo !== 'medio_pago').slice(0, MAX_PROMOS)
  const hoy = fechaLocal(ahora)
  const prodIds: number[] = [], catIds: number[] = []
  for (const p of todas) {
    if (p.tipo === 'combo') prodIds.push(...p.config.items.map(i => i.productoId))
    else if (p.tipo !== 'medio_pago') { prodIds.push(...p.config.productos); if (p.config.categoriaId != null) catIds.push(p.config.categoriaId) }
  }
  const uidPromo = await mapaUids('promociones', todas.map(p => p.id))
  const uidProd = await mapaUids('productos', prodIds)
  const uidCat = await mapaUids('categorias', catIds)
  const productosDe = (ids: number[]) => ids.map(i => uidProd.get(i)).filter((u): u is string => !!u)
  const out: Record<string, unknown>[] = []
  for (const p of todas) {
    const uid = uidPromo.get(p.id)
    if (!uid) continue
    const conDias = !!p.diasSemana?.length
    const base = {
      uid, nombre: p.nombre.trim().slice(0, 120) || 'Promoción',
      desde: conDias ? hoy : p.desde, hasta: conDias ? hoy : p.hasta, en_mayorista: false,
    }
    const aQuien = (c: { productos: number[]; categoriaId: number | null }) => ({
      productos: productosDe(c.productos), categorias: c.categoriaId != null && uidCat.get(c.categoriaId) ? [uidCat.get(c.categoriaId)!] : [],
    })
    const x = p as Promocion
    if (x.tipo === 'nxm') out.push({ ...base, tipo: 'nxm', datos: { lleva: x.config.n, paga: x.config.m }, ...aQuien(x.config) })
    else if (x.tipo === 'segunda') out.push({ ...base, tipo: 'segunda', datos: { pct: x.config.pct }, ...aQuien(x.config) })
    else if (x.tipo === 'mayorista') out.push({ ...base, tipo: 'precio_cantidad', datos: { desde: x.config.desde, precio: Math.round(x.config.precio) }, ...aQuien(x.config) })
    else if (x.tipo === 'combo') {
      const items = x.config.items.map(i => ({ uid: uidProd.get(i.productoId), cantidad: i.cantidad })).filter(i => !!i.uid)
      if (items.length) out.push({ ...base, tipo: 'combo', datos: { items, precio: Math.round(x.config.precio) }, productos: items.map(i => i.uid), categorias: [] })
    }
  }
  return out
}

/** Los cupones sin usar y sin vencer (solo con "Cupones" prendido). */
async function armarCupones(prendidos: boolean) {
  if (!prendidos) return []
  const db = await getDb()
  const f = await db.select<{ codigo: string; porcentaje: number; vence: string }[]>(
    `SELECT codigo, porcentaje, vence FROM cupones WHERE usado_venta_id IS NULL AND usado_en IS NULL AND substr(vence, 1, 10) >= ?
      ORDER BY creado_en DESC LIMIT ${MAX_CUPONES}`, [fechaLocal()])
  return f.filter(c => c.codigo?.trim()).map(c => ({
    codigo: c.codigo.trim().toUpperCase().slice(0, 30), tipo: 'pct', valor: Number(c.porcentaje) || 0, minimo: 0, usos_max: 1, vence: c.vence.slice(0, 10),
  }))
}

/** Las listas de precios y sus precios por producto publicado (solo con el mayorista activo). */
async function armarListas(mayorista: boolean, productos: ProductoOnline[], ids: Map<string, number>) {
  if (!mayorista) return { listas: [], listas_precios: [] }
  const db = await getDb()
  const ls = await db.select<{ id: number; nombre: string; ajuste_pct: number; solo_estos: number | null }[]>('SELECT id, nombre, ajuste_pct, solo_estos FROM listas_precio WHERE activa = 1 ORDER BY nombre')
  const uids = await mapaUids('listas_precio', ls.map(l => l.id))
  const fijos = new Map((await db.select<{ lista_id: number; producto_id: number; precio: number }[]>('SELECT lista_id, producto_id, precio FROM precios_lista'))
    .map(p => [`${p.lista_id}:${p.producto_id}`, p.precio]))
  const listas: Record<string, unknown>[] = []
  const precios: Record<string, unknown>[] = []
  for (const l of ls) {
    const uid = uids.get(l.id)
    if (!uid) continue
    listas.push({ uid, nombre: l.nombre.slice(0, 120), solo_estos: l.solo_estos === 1 })
    for (const p of productos) {
      const id = ids.get(p.uid)!
      if (l.solo_estos === 1 && !fijos.has(`${l.id}:${id}`)) continue
      if (precios.length >= MAX_LISTAS_PRECIOS) break
      precios.push({ lista_uid: uid, producto_uid: p.uid, precio: precioEnLista(p.precio, id, { id: l.id, ajustePct: Number(l.ajuste_pct) || 0 }, fijos) })
    }
  }
  return { listas, listas_precios: precios }
}

// ── Publicar ─────────────────────────────────────────────────────────────────

let pendientes = new Set<ParteCatalogo>()
let forzar = false
let reloj: ReturnType<typeof setTimeout> | null = null
let cuando = 0
let publicando: Promise<void> | null = null

/**
 * Publica pronto (a los `demoraMs`). `forzado`: manda todo aunque no haya cambiado. Una sola
 * publicación a la vez: lo que se pide mientras tanto se junta y sale después.
 */
export function publicarCatalogoPronto(partes: ParteCatalogo[] = TODO_CATALOGO, demoraMs = 30_000, forzado = false): void {
  for (const p of partes) pendientes.add(p)
  if (forzado) forzar = true
  if (publicando) return
  const objetivo = Date.now() + demoraMs
  if (reloj && cuando <= objetivo) return
  if (reloj) clearTimeout(reloj)
  cuando = objetivo
  reloj = setTimeout(() => { reloj = null; void correrPublicacion() }, demoraMs)
}

async function correrPublicacion(): Promise<void> {
  if (publicando) return publicando
  publicando = (async () => {
    while (pendientes.size) {
      const partes = [...pendientes]
      const f = forzar
      pendientes = new Set(); forzar = false
      try { await publicarCatalogoAhora(partes, f) } catch (e) {
        // Se reintenta en la próxima vuelta (cada 5 minutos), sin molestar.
        useCatalogoOnline.setState({ error: e instanceof Error ? e.message : mensajeError(undefined) })
        break
      }
    }
  })().finally(() => {
    publicando = null
    if (pendientes.size && !reloj) publicarCatalogoPronto([...pendientes], 5_000)
  })
  return publicando
}

/**
 * Publica ya lo que cambió de las partes pedidas (o todo, con `forzado`). Solo con el catálogo
 * activo y en la PC que publica. Devuelve false si no le toca publicar.
 */
export async function publicarCatalogoAhora(partes: ParteCatalogo[] = TODO_CATALOGO, forzado = false): Promise<boolean> {
  const g = await leerGuardadoCatalogo()
  const carta = await leerGuardadoCarta()
  // 54: también con solo la carta activa (entonces van solo las categorías y los productos).
  if (!(g.activo || carta.activa) || !(await esPublicador())) return false
  const quien: QuienPublica = { catalogo: g.activo, carta: carta.activa }
  const cfg = completarCatalogo(g.local?.catalogo_config)
  const quiere = new Set(g.activo ? partes : partes.filter(p => p === 'categorias' || p === 'productos'))
  // Las listas usan los productos publicados: si van listas, se arman también los productos.
  const armado = quiere.has('productos') || quiere.has('listas') ? await armarProductos(true, quien) : null
  const datos: Partial<Record<ParteCatalogo, unknown>> = {}
  // 61: la carta va como se publicó la última vez desde el editor, no como está en el borrador.
  const foto = carta.activa ? await asegurarPublicada() : null
  if (quiere.has('categorias')) {
    const vivas = await armarCategorias(quien)
    datos.categorias = foto ? categoriasConFoto(vivas, foto, g.activo, t => horarioDeCategoria(t, carta.turnos, carta.porHorario)) : vivas
  }
  if (armado && quiere.has('productos')) {
    if (foto) {
      const subidas = await fotosSubidas()
      const r = productosConFoto(armado.productos, armado.extra, foto, h => subidas.get(h))
      datos.productos = r.productos
      // Lo del catálogo se publica solo: queda anotado como publicado (si no, contaría como un cambio).
      if (JSON.stringify(r.foto.platos) !== JSON.stringify(foto.platos)) await guardarPublicada({ ...r.foto, act: new Date().toISOString() })
    } else datos.productos = armado.productos
  }
  if (quiere.has('promos')) datos.promos = await armarPromos()
  if (quiere.has('cupones')) datos.cupones = await armarCupones(cfg.cupones)
  if (armado && quiere.has('listas')) datos.listas = await armarListas(g.mayorista, armado.productos, armado.ids)

  const huellas: Partial<Record<ParteCatalogo, string>> = {}
  const cambiadas: ParteCatalogo[] = []
  for (const p of Object.keys(datos) as ParteCatalogo[]) {
    huellas[p] = await huellaDe(datos[p])
    if (forzado || huellas[p] !== g.huellas[p]) cambiadas.push(p)
  }
  const recortados = armado ? armado.recortados : g.recortados
  if (cambiadas.length) {
    const hecho: ParteCatalogo[] = []
    try {
      // Categorías y productos juntos; las promos aparte (si Supabase no acepta alguna, el resto igual va).
      const cuerpo: Record<string, unknown> = {}
      if (cambiadas.includes('categorias')) cuerpo.categorias = datos.categorias
      if (cambiadas.includes('productos')) { cuerpo.productos = datos.productos; cuerpo.variantes = [] }
      if (cambiadas.includes('cupones')) cuerpo.cupones = datos.cupones
      if (cambiadas.includes('listas')) Object.assign(cuerpo, datos.listas as object)
      if (Object.keys(cuerpo).length) {
        await publicarRemoto(cuerpo)
        hecho.push(...cambiadas.filter(p => p !== 'promos'))
        // 54: `publicar` deja todo sin agotar: con la carta activa, va lo agotado enseguida.
        if (cuerpo.productos && carta.activa) {
          await publicarAgotadosAhora().then(() => useCartaOnline.setState({ error: null }))
            .catch(e => useCartaOnline.setState({ error: e instanceof Error ? e.message : mensajeError(undefined) }))
        }
      }
      if (cambiadas.includes('promos')) {
        const promos = datos.promos as { tipo: string }[]
        try { await publicarRemoto({ promos }) } catch (e) {
          // Por si el servidor todavía no conoce "2da unidad": se publican las demás.
          if (!(e instanceof ErrorReservas) || e.codigo !== 'datos_invalidos' || !promos.some(p => p.tipo === 'segunda')) throw e
          await publicarRemoto({ promos: promos.filter(p => p.tipo !== 'segunda') })
        }
        hecho.push('promos')
      }
    } finally {
      if (hecho.length) {
        const ahora = new Date().toISOString()
        await cambiarGuardadoCatalogo(k => ({
          ...k, publicadoEn: ahora, recortados,
          huellas: { ...k.huellas, ...Object.fromEntries(hecho.map(p => [p, huellas[p]])) },
        }))
      }
    }
  } else if (recortados !== g.recortados) {
    await cambiarGuardadoCatalogo(k => ({ ...k, recortados }))
  }
  useCatalogoOnline.setState({ error: null })
  return true
}

/**
 * 61: «Publicar» del editor de la carta. Después de lo que esté saliendo (una publicación a la vez), sube
 * las fotos que faltan, deja `foto` como lo publicado y manda las opciones (`mandarOpciones`) y los platos.
 * Si algo falla, lo publicado vuelve a ser lo de antes y lanza.
 */
export async function publicarCartaYa(foto: FotoCarta, mandarOpciones: () => Promise<void>): Promise<void> {
  while (publicando) await publicando
  const p = (async () => {
    const antes = await leerPublicada()
    await subirFotosDePlatos(foto)
    await guardarPublicada(foto)
    try {
      await mandarOpciones()
      await publicarCatalogoAhora(['categorias', 'productos'], true)
    } catch (e) { await restaurarPublicada(antes); throw e }
  })()
  publicando = p.catch(() => {}).finally(() => {
    publicando = null
    if (pendientes.size && !reloj) publicarCatalogoPronto([...pendientes], 5_000)
  })
  return p
}

// ── En marcha ────────────────────────────────────────────────────────────────

/** Mira en Supabase si el catálogo sigue activo (multi-local: lo pudo activar otra PC). */
export async function refrescarCatalogo(): Promise<GuardadoCatalogo> {
  const g = await leerGuardadoCatalogo()
  if (!(await esPublicador())) return g
  // Con 1 PC solo se activa desde esta PC: sin activarlo, no se le pregunta nada a Supabase.
  if (!g.activo && !g.mayorista && !esMultilocal(await leerInfoCajas())) return g
  const l = await estadoCatalogo()
  return cambiarGuardadoCatalogo(k => ({
    ...k, local: { ...l, catalogo_config: completarCatalogo(l.catalogo_config), mayorista_config: completarMayorista(l.mayorista_config) },
    activo: l.catalogo_activo, mayorista: l.mayorista_activo,
  }))
}

/**
 * Arranca el catálogo online (App, con la licencia activa): al abrir publica todo; cada 5 minutos
 * lo que cambió; a las 00:05 todo (las promos del día); y a los 30 s de un cambio en el inventario,
 * los productos. Devuelve con qué pararlo.
 */
export function iniciarCatalogoOnline(): () => void {
  let vivo = true
  const silencio = (e: unknown) => useCatalogoOnline.setState({ error: e instanceof Error ? e.message : mensajeError(undefined) })
  void (async () => {
    const g = await leerGuardadoCatalogo()
    useCatalogoOnline.setState({ activo: g.activo, mayorista: g.mayorista, publicadoEn: g.publicadoEn, recortados: g.recortados })
    const r = await refrescarCatalogo().catch(e => { silencio(e); return g })
    if (!vivo || !r.activo) return
    publicarCatalogoPronto(TODO_CATALOGO, 0, true)
    await cambiarGuardadoCatalogo(k => ({ ...k, dia: fechaLocal() }))
  })().catch(silencio)

  // Cada minuto: ¿ya son las 00:05 de un día nuevo?
  const t1 = setInterval(() => {
    const ahora = new Date()
    if (ahora.getHours() === 0 && ahora.getMinutes() < 5) return
    void (async () => {
      const g = await leerGuardadoCatalogo()
      const hoy = fechaLocal(ahora)
      if (!g.activo || g.dia === hoy) return
      await cambiarGuardadoCatalogo(k => ({ ...k, dia: hoy }))
      publicarCatalogoPronto(TODO_CATALOGO, 0, true)
    })().catch(silencio)
  }, 60_000)

  // Cada 5 minutos: si sigue activo y lo que cambió (el stock, los cupones nuevos…).
  const t2 = setInterval(() => {
    void (async () => { const g = await refrescarCatalogo(); if (g.activo) publicarCatalogoPronto(TODO_CATALOGO, 0) })().catch(silencio)
  }, 5 * 60_000)

  // Cambios en el inventario (también con solo la carta activa, 54), las promociones o las listas.
  const activo = () => useCatalogoOnline.getState().activo
  const q1 = useInventarioStore.subscribe((s, a) => {
    if ((activo() || useCartaOnline.getState().activa) && (s.productos !== a.productos || s.categorias !== a.categorias)) publicarCatalogoPronto(['categorias', 'productos'], 30_000)
  })
  const q2 = usePromosStore.subscribe((s, a) => { if (activo() && s.promos !== a.promos) publicarCatalogoPronto(['promos'], 5_000) })
  const q3 = useListasPrecio.subscribe((s, a) => {
    if (activo() && (s.listas !== a.listas || s.fijos !== a.fijos)) publicarCatalogoPronto(['listas'], 5_000)
  })
  return () => { vivo = false; clearInterval(t1); clearInterval(t2); q1(); q2(); q3() }
}

// ── La pantalla ──────────────────────────────────────────────────────────────

/** Publica ya todo (lo usa la pantalla al guardar), por la misma cola que lo automático. */
export function publicarCatalogoYa(): Promise<void> {
  for (const p of TODO_CATALOGO) pendientes.add(p)
  forzar = true
  if (reloj) { clearTimeout(reloj); reloj = null }
  return correrPublicacion()
}

/**
 * Guarda en Supabase lo que cambió de la configuración (activar, cómo te piden, el mayorista…) y lo
 * deja en esta PC. Con el catálogo activo, publica todo (si eso falla, queda el error en la pantalla
 * y se reintenta solo). Devuelve la ficha como quedó.
 */
export async function guardarCatalogo(cambio: Parameters<typeof guardarCatalogoRemoto>[0], accion = 'Guardó el catálogo online'): Promise<LocalCatalogo> {
  exigirEditar('configuracion')
  await guardarCatalogoRemoto(cambio)
  const l = await estadoCatalogo()
  await cambiarGuardadoCatalogo(k => ({ ...k, local: l, activo: l.catalogo_activo, mayorista: l.mayorista_activo }))
  await registrarActividad({ modulo: 'Configuración', accion, detalle: l.url ?? undefined })
  if (l.catalogo_activo) await publicarCatalogoYa()
  return l
}
