import * as XLSX from 'xlsx'
import * as cptable from 'xlsx/dist/cpexcel'

// Lectura de planillas (desde 3.4.0): .xlsx, .xls y .csv con SheetJS. Todo pasa en la PC.
// Cada celda guarda el valor crudo (número si Excel lo tiene como número) y el texto que se ve
// (con ceros adelante en los códigos formateados). Los .csv se leen como texto, sin adivinar números,
// para que "1.234,56" y "0779…" lleguen tal cual.

XLSX.set_cptable(cptable)

/** Más filas no se importan de una vez (como dice la pantalla). */
export const MAX_FILAS = 20000

export interface Celda {
  /** Número, texto, booleano o null si está vacía. */
  v: string | number | boolean | null
  /** Lo que muestra Excel ('' si está vacía). */
  w: string
}

export interface Tabla {
  /** Títulos de las columnas (los vacíos quedan como "Columna C"). */
  encabezados: string[]
  /** Filas con datos (sin la de títulos ni las vacías). `numero` es la fila de Excel (empieza en 1). */
  filas: { numero: number; celdas: Celda[] }[]
}

export interface Libro {
  archivo: string
  hojas: string[]
  /** Tabla de una hoja. Lanza si está vacía o tiene demasiadas filas. */
  tabla: (hoja: string) => Tabla
}

export const EXTENSIONES = ['xlsx', 'xls', 'csv']

const VACIA: Celda = { v: null, w: '' }

/** Texto de un .csv: UTF-8 si lo es; si no, Windows-1252 (lo que guarda Excel en español). */
function decodificarCsv(bytes: Uint8Array): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes).replace(/^﻿/, '')
  } catch {
    return new TextDecoder('windows-1252').decode(bytes)
  }
}

export function leerLibro(archivo: string, bytes: Uint8Array): Libro {
  const ext = archivo.split('.').pop()?.toLowerCase() ?? ''
  if (!EXTENSIONES.includes(ext)) throw new Error('Elegí un archivo .xlsx, .xls o .csv.')
  let wb: XLSX.WorkBook
  try {
    wb = ext === 'csv'
      ? XLSX.read(decodificarCsv(bytes), { type: 'string', raw: true, cellDates: false })
      : XLSX.read(bytes, { type: 'array', cellDates: false })
  } catch (e) {
    console.error('leer planilla', e)
    throw new Error('No se pudo leer el archivo. Abrilo en Excel, guardalo de nuevo como .xlsx y probá otra vez.')
  }
  if (!wb.SheetNames.length) throw new Error('El archivo no tiene hojas.')
  return { archivo, hojas: wb.SheetNames, tabla: hoja => tablaDeHoja(wb.Sheets[hoja]) }
}

function tablaDeHoja(ws: XLSX.WorkSheet | undefined): Tabla {
  if (!ws || !ws['!ref']) throw new Error('Esa hoja está vacía.')
  const r = XLSX.utils.decode_range(ws['!ref'])
  const leidas: { numero: number; celdas: Celda[] }[] = []
  for (let f = r.s.r; f <= r.e.r; f++) {
    const celdas: Celda[] = []
    let algo = false
    for (let c = r.s.c; c <= r.e.c; c++) {
      const cel = ws[XLSX.utils.encode_cell({ r: f, c })] as XLSX.CellObject | undefined
      if (!cel || cel.v === undefined || cel.v === null || cel.t === 'z' || cel.t === 'e' || (typeof cel.v === 'string' && !cel.v.trim())) {
        celdas.push(VACIA)
        continue
      }
      const v = cel.v instanceof Date ? cel.v.toISOString().slice(0, 10) : cel.v
      celdas.push({ v, w: (cel.w ?? String(v)).trim() })
      algo = true
    }
    if (algo) leidas.push({ numero: f + 1, celdas })
    if (leidas.length > MAX_FILAS + 1) {
      throw new Error(`El archivo tiene más de ${MAX_FILAS.toLocaleString('es-AR')} filas. Dividilo en partes e importalas de a una.`)
    }
  }
  if (leidas.length < 2) throw new Error('La hoja no tiene datos: hace falta una fila de títulos y al menos una fila con productos.')
  const [titulos, ...filas] = leidas
  // Sin columnas vacías al final.
  let ancho = titulos.celdas.length
  while (ancho > 0 && !titulos.celdas[ancho - 1].w && filas.every(x => !x.celdas[ancho - 1]?.w)) ancho--
  const encabezados = titulos.celdas.slice(0, ancho).map((c, i) => c.w || `Columna ${XLSX.utils.encode_col(r.s.c + i)}`)
  return { encabezados, filas: filas.map(x => ({ numero: x.numero, celdas: x.celdas.slice(0, ancho) })) }
}

// ── Escribir ─────────────────────────────────────────────────────────────────

export type ValorHoja = string | number | null

export interface HojaNueva {
  nombre: string
  columnas: { titulo: string; ancho?: number; formato?: 'pesos' | 'cantidad' | 'texto' }[]
  filas: ValorHoja[][]
}

/** Arma un .xlsx con una o varias hojas. Los montos van como número con formato $ (pesos). */
export function armarLibro(hojas: HojaNueva[]): Uint8Array {
  const wb = XLSX.utils.book_new()
  for (const h of hojas) {
    const ws = XLSX.utils.aoa_to_sheet([h.columnas.map(c => c.titulo), ...h.filas])
    ws['!cols'] = h.columnas.map(c => ({ wch: c.ancho ?? Math.max(10, c.titulo.length + 2) }))
    h.columnas.forEach((col, ci) => {
      if (!col.formato) return
      for (let fi = 0; fi < h.filas.length; fi++) {
        const cel = ws[XLSX.utils.encode_cell({ r: fi + 1, c: ci })] as XLSX.CellObject | undefined
        if (!cel) continue
        if (col.formato === 'texto') { cel.t = 's'; cel.v = String(cel.v); cel.z = '@' }
        else if (typeof cel.v === 'number') cel.z = col.formato === 'pesos' ? '"$" #,##0.00' : '0.###'
      }
    })
    XLSX.utils.book_append_sheet(wb, ws, h.nombre.slice(0, 31))
  }
  return new Uint8Array(XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer)
}
