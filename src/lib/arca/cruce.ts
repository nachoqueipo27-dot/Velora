import type { Tabla } from '../excel/leer'
import { normalizar } from '../excel/valores'
import type { Comprobante } from './emitir'

// Comparar con "Mis Comprobantes" de ARCA (40b): se carga el archivo de emitidos que se descarga
// de ARCA (CSV o Excel) y se cruza por tipo, punto de venta y número. Solo informativo.

export interface EnArca { tipo: number; ptoVta: number; numero: number; fecha: string; total: number | null; receptor: string }
export interface Cruce { coinciden: number; soloEnArca: EnArca[]; soloEnVelora: Comprobante[]; distintoImporte: { arca: EnArca; velora: Comprobante }[] }

const col = (enc: string[], ...nombres: string[]) => enc.findIndex(e => nombres.some(n => normalizar(e).includes(n)))
const numero = (v: unknown) => {
  if (typeof v === 'number') return v
  const s = String(v ?? '').trim()
  if (!s) return NaN
  // "1.234,56" (Argentina) o "1234.56".
  return Number(/,\d{1,2}$/.test(s) ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, ''))
}

/** Lee el archivo de Mis Comprobantes (busca la fila de títulos: puede haber un título arriba). */
export function leerMisComprobantes(t: Tabla): EnArca[] {
  let enc = t.encabezados
  let filas = t.filas
  const tieneTitulos = (e: string[]) => col(e, 'tipo') >= 0 && col(e, 'punto de venta', 'pto vta', 'punto vta') >= 0
  if (!tieneTitulos(enc)) {
    const i = filas.findIndex(f => tieneTitulos(f.celdas.map(c => c.w || String(c.v ?? ''))))
    if (i < 0) throw new Error('El archivo no parece el de Mis Comprobantes (no encontré las columnas Tipo y Punto de Venta).')
    enc = filas[i].celdas.map(c => c.w || String(c.v ?? ''))
    filas = filas.slice(i + 1)
  }
  const iTipo = col(enc, 'tipo'), iPv = col(enc, 'punto de venta', 'pto vta', 'punto vta'), iNum = col(enc, 'numero desde', 'nro desde', 'numero', 'nro')
  const iFecha = col(enc, 'fecha'), iTotal = col(enc, 'imp total', 'importe total', 'total'), iRec = col(enc, 'denominacion', 'receptor')
  if (iNum < 0) throw new Error('El archivo no tiene la columna del número de comprobante.')
  const res: EnArca[] = []
  for (const f of filas) {
    const v = (i: number) => (i >= 0 ? f.celdas[i]?.v ?? f.celdas[i]?.w : null)
    const tipo = parseInt(String(v(iTipo) ?? ''), 10)
    const pv = parseInt(String(v(iPv) ?? ''), 10)
    const n = parseInt(String(v(iNum) ?? ''), 10)
    if (!tipo || !pv || !n) continue
    const tot = numero(v(iTotal))
    res.push({ tipo, ptoVta: pv, numero: n, fecha: String(v(iFecha) ?? ''), total: Number.isFinite(tot) ? Math.round(tot * 100) : null, receptor: String(v(iRec) ?? '') })
  }
  return res
}

export function cruzar(arca: EnArca[], velora: Comprobante[]): Cruce {
  const clave = (t: number, pv: number, n: number) => `${t}-${pv}-${n}`
  const deVelora = new Map(velora.filter(c => c.numero).map(c => [clave(c.tipoCbte, c.ptoVta, c.numero!), c]))
  const vistos = new Set<string>()
  const r: Cruce = { coinciden: 0, soloEnArca: [], soloEnVelora: [], distintoImporte: [] }
  for (const a of arca) {
    const k = clave(a.tipo, a.ptoVta, a.numero)
    const v = deVelora.get(k)
    if (!v) { r.soloEnArca.push(a); continue }
    vistos.add(k)
    if (a.total !== null && Math.abs(a.total - v.impTotal) > 1) r.distintoImporte.push({ arca: a, velora: v })
    else r.coinciden++
  }
  // De Velora y no en ARCA: solo los de los puntos de venta y el período que trae el archivo.
  const pvs = new Set(arca.map(a => a.ptoVta))
  for (const [k, v] of deVelora) if (!vistos.has(k) && pvs.has(v.ptoVta)) r.soloEnVelora.push(v)
  return r
}
