import { verificadorValido } from '../barras'
import { leerCodigo, normalizar } from './valores'
import type { Tabla } from './leer'

// Qué dato de Velora es cada columna de la planilla (desde 3.4.0). Velora adivina por el título
// y el comercio lo corrige en el paso «Unir columnas».

export type TipoImportacion = 'productos' | 'clientes' | 'proveedores'

export interface Campo {
  id: string
  etiqueta: string
  /** Títulos que se reconocen (normalizados: sin acentos, en minúsculas). */
  sinonimos: string[]
  obligatorio?: boolean
}

export const CAMPOS: Record<TipoImportacion, Campo[]> = {
  productos: [
    { id: 'nombre', etiqueta: 'Nombre', obligatorio: true, sinonimos: ['nombre', 'producto', 'articulo', 'nombre del producto', 'nombre producto', 'detalle', 'item', 'titulo'] },
    { id: 'descripcion', etiqueta: 'Descripción', sinonimos: ['descripcion', 'descripcion larga', 'observaciones', 'notas'] },
    { id: 'barras', etiqueta: 'Código de barras', sinonimos: ['codigo de barras', 'cod de barras', 'cod barras', 'codigo barras', 'codigo barra', 'cod barra', 'codbarra', 'codbarras', 'barras', 'ean', 'ean13', 'ean 13', 'ean8', 'upc', 'gtin'] },
    { id: 'sku', etiqueta: 'Código / SKU', sinonimos: ['sku', 'codigo', 'cod', 'codigo interno', 'cod interno', 'codigo articulo', 'cod articulo', 'id articulo', 'referencia', 'ref', 'plu'] },
    { id: 'precio', etiqueta: 'Precio de venta', sinonimos: ['precio', 'precio de venta', 'precio venta', 'pvp', 'precio final', 'precio publico', 'precio al publico', 'p venta', 'venta', 'precio unitario', 'importe'] },
    { id: 'costo', etiqueta: 'Costo', sinonimos: ['costo', 'precio de costo', 'precio costo', 'costo unitario', 'p costo', 'precio de compra', 'precio compra', 'compra'] },
    { id: 'stock', etiqueta: 'Stock', sinonimos: ['stock', 'stock actual', 'cantidad', 'cant', 'existencia', 'existencias', 'unidades', 'inventario'] },
    { id: 'categoria', etiqueta: 'Categoría', sinonimos: ['categoria', 'rubro', 'familia', 'seccion', 'grupo', 'departamento', 'linea', 'subrubro'] },
    { id: 'unidad', etiqueta: 'Unidad', sinonimos: ['unidad', 'unidad de medida', 'um', 'u m', 'medida', 'se vende por', 'unidad medida'] },
    { id: 'minimo', etiqueta: 'Stock mínimo', sinonimos: ['minimo', 'stock minimo', 'stock min', 'min', 'punto de pedido', 'reposicion', 'stock de seguridad'] },
    // 40 (ARCA): la alícuota de IVA del producto (21, 10,5, 27, 5, 2,5, 0 o exento).
    { id: 'iva', etiqueta: 'IVA', sinonimos: ['iva', 'alicuota', 'alicuota iva', 'alicuota de iva', 'tasa iva', 'iva %', 'porcentaje iva'] },
  ],
  clientes: [
    { id: 'nombre', etiqueta: 'Nombre', obligatorio: true, sinonimos: ['nombre', 'cliente', 'nombre y apellido', 'apellido y nombre', 'razon social', 'nombre completo', 'denominacion'] },
    { id: 'apellido', etiqueta: 'Apellido (se suma al nombre)', sinonimos: ['apellido', 'apellidos'] },
    { id: 'documento', etiqueta: 'DNI o CUIT', sinonimos: ['dni', 'cuit', 'cuil', 'documento', 'doc', 'nro documento', 'numero de documento', 'dni cuit', 'cuit dni'] },
    { id: 'telefono', etiqueta: 'Teléfono', sinonimos: ['telefono', 'tel', 'celular', 'cel', 'whatsapp', 'movil', 'telefonos'] },
    { id: 'email', etiqueta: 'Email', sinonimos: ['email', 'mail', 'e mail', 'correo', 'correo electronico'] },
    { id: 'direccion', etiqueta: 'Dirección', sinonimos: ['direccion', 'domicilio', 'calle', 'localidad'] },
    { id: 'categoria', etiqueta: 'Categoría', sinonimos: ['categoria', 'tipo', 'tipo de cliente', 'segmento'] },
    { id: 'notas', etiqueta: 'Notas', sinonimos: ['notas', 'nota', 'observaciones', 'obs', 'comentarios'] },
  ],
  proveedores: [
    { id: 'nombre', etiqueta: 'Nombre', obligatorio: true, sinonimos: ['nombre', 'proveedor', 'razon social', 'empresa', 'denominacion'] },
    { id: 'rubro', etiqueta: 'Rubro', sinonimos: ['rubro', 'categoria', 'actividad', 'tipo'] },
    { id: 'contacto', etiqueta: 'Contacto', sinonimos: ['contacto', 'persona de contacto', 'vendedor', 'representante', 'responsable'] },
    { id: 'telefono', etiqueta: 'Teléfono', sinonimos: ['telefono', 'tel', 'celular', 'cel', 'whatsapp', 'movil', 'telefonos'] },
    { id: 'email', etiqueta: 'Email', sinonimos: ['email', 'mail', 'e mail', 'correo', 'correo electronico'] },
    { id: 'direccion', etiqueta: 'Dirección', sinonimos: ['direccion', 'domicilio', 'calle', 'localidad'] },
    { id: 'plazo', etiqueta: 'Plazo de pago (días)', sinonimos: ['plazo', 'plazo de pago', 'plazo pago', 'dias de pago', 'dias', 'condicion de pago'] },
    { id: 'notas', etiqueta: 'Notas', sinonimos: ['notas', 'nota', 'observaciones', 'obs', 'comentarios'] },
  ],
}

/** Columna → campo (o null = "No importar"). */
export type Mapeo = (string | null)[]

/** ¿Los valores de la columna parecen códigos de barras de fabricante (EAN/UPC con dígito válido)? */
function pareceBarras(tabla: Tabla, col: number): boolean {
  let vistos = 0, ean = 0
  for (const f of tabla.filas.slice(0, 50)) {
    let c: string | null = null
    try { c = leerCodigo(f.celdas[col]) } catch { /* notación científica: cuenta como no */ }
    if (!c) continue
    vistos++
    if (/^(\d{8}|\d{12,14})$/.test(c) && verificadorValido(c)) ean++
  }
  return vistos > 0 && ean / vistos >= 0.6
}

/** Velora adivina el campo de cada columna por el título: primero los iguales, después los que lo contienen. */
export function adivinarMapeo(tipo: TipoImportacion, tabla: Tabla): Mapeo {
  const campos = CAMPOS[tipo]
  const titulos = tabla.encabezados.map(normalizar)
  const mapeo: Mapeo = titulos.map(() => null)
  const usado = new Set<string>()
  const asignar = (col: number, campo: string) => { if (mapeo[col] === null && !usado.has(campo)) { mapeo[col] = campo; usado.add(campo) } }
  for (const campo of campos) {
    const col = titulos.findIndex((t, i) => mapeo[i] === null && campo.sinonimos.includes(t))
    if (col >= 0) asignar(col, campo.id)
  }
  for (const campo of campos) {
    if (usado.has(campo.id)) continue
    const col = titulos.findIndex((t, i) => mapeo[i] === null && t.length > 2 && campo.sinonimos.some(s => s.length > 3 && (` ${t} `).includes(` ${s} `)))
    if (col >= 0) asignar(col, campo.id)
  }
  if (tipo === 'productos') {
    // Muchos sistemas exportan "Código | Descripción | Precio": la descripción es el nombre.
    if (!usado.has('nombre')) {
      const d = mapeo.indexOf('descripcion')
      if (d >= 0) { mapeo[d] = 'nombre'; usado.delete('descripcion'); usado.add('nombre') }
    }
    // "Código" con EAN adentro: es el código de barras.
    const s = mapeo.indexOf('sku')
    if (s >= 0 && !usado.has('barras') && pareceBarras(tabla, s)) { mapeo[s] = 'barras'; usado.delete('sku'); usado.add('barras') }
  }
  return mapeo
}

/** Campos obligatorios que no tienen columna. */
export const faltantes = (tipo: TipoImportacion, mapeo: Mapeo) =>
  CAMPOS[tipo].filter(c => c.obligatorio && !mapeo.includes(c.id))

/** Índice de la columna de cada campo. */
export function columnas(mapeo: Mapeo): Record<string, number> {
  const r: Record<string, number> = {}
  mapeo.forEach((c, i) => { if (c && r[c] === undefined) r[c] = i })
  return r
}
