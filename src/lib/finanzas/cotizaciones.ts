import { getDb } from '../../db'
import { URL_FUNCIONES } from '../funcionesNube'
import { ejecutarScript, textoSql } from './sql'

// Cotizaciones del dólar (oficial, MEP y blue, por día) e IPC nacional mensual.
//  - Se bajan de la Edge Function `cotizaciones` al entrar a Finanzas, como mucho una vez por
//    día y solo lo nuevo (desde la última fecha guardada). La primera vez, desde el
//    movimiento de Finanzas más viejo.
//  - Sin internet se usa lo guardado. Son datos públicos: no dependen de la licencia ni del
//    soporte, y al pedirlos no se manda nada del comercio (solo las fechas desde cuándo).

export type Casa = 'oficial' | 'mep' | 'blue'
export const CASAS: { id: Casa; label: string }[] = [
  { id: 'oficial', label: 'Oficial' }, { id: 'mep', label: 'MEP' }, { id: 'blue', label: 'Blue' },
]
export const etiquetaCasa = (c: Casa) => CASAS.find(x => x.id === c)?.label ?? c

export interface Cotizacion { fecha: string; venta: number }
export interface IndiceIpc { mes: string; indice: number }

/** Lo guardado en la PC, ordenado por fecha (para convertir montos). */
export interface DatosConversion {
  dolar: Record<Casa, Cotizacion[]>
  ipc: IndiceIpc[]
}

const CLAVE_DESCARGA = 'cotizaciones_ultima_descarga'
export const CLAVE_DOLAR_PREFERIDO = 'finanzas_dolar_preferido'
const ESPERA_MS = 20000
const FECHA = /^\d{4}-\d{2}-\d{2}$/
const MES = /^\d{4}-\d{2}$/
const ES_CASA = (c: unknown): c is Casa => c === 'oficial' || c === 'mep' || c === 'blue'

const hoy = () => new Date().toISOString().slice(0, 10)

async function leerConfig(clave: string): Promise<string | null> {
  const db = await getDb()
  const f = await db.select<{ valor: string }[]>('SELECT valor FROM configuracion WHERE clave = ?', [clave])
  return f[0]?.valor ?? null
}

async function guardarConfig(clave: string, valor: string): Promise<void> {
  const db = await getDb()
  await db.execute(
    `INSERT INTO configuracion (clave, valor) VALUES (?, ?) ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor`, [clave, valor])
}

/** Dólar elegido en Configuración → Finanzas (por defecto MEP). */
export async function leerDolarPreferido(): Promise<Casa> {
  const v = await leerConfig(CLAVE_DOLAR_PREFERIDO)
  return ES_CASA(v) ? v : 'mep'
}

export async function guardarDolarPreferido(casa: Casa): Promise<void> {
  if (!ES_CASA(casa)) throw new Error('Dólar inválido.')
  await guardarConfig(CLAVE_DOLAR_PREFERIDO, casa)
}

const numero = (n: unknown) => (typeof n === 'number' && Number.isFinite(n) && n > 0 ? n : null)

/**
 * Pide lo nuevo a la Edge Function (si hoy todavía no se pidió) y lo guarda.
 * 'al_dia': ya se pidió hoy · 'actualizado': se guardó lo nuevo · 'sin_conexion': falló (queda lo guardado).
 */
export async function actualizarCotizaciones(forzar = false): Promise<'al_dia' | 'actualizado' | 'sin_conexion'> {
  const db = await getDb()
  if (!forzar && (await leerConfig(CLAVE_DESCARGA)) === hoy()) return 'al_dia'

  const [rango] = await db.select<{ min_c: string | null; max_c: string | null; max_i: string | null; min_mov: string | null }[]>(
    `SELECT (SELECT MIN(fecha) FROM cotizaciones) AS min_c, (SELECT MAX(fecha) FROM cotizaciones) AS max_c,
            (SELECT MAX(mes) FROM ipc) AS max_i, (SELECT MIN(substr(fecha, 1, 10)) FROM movimientos_fin) AS min_mov`)
  const hace30 = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10)
  const masViejo = rango?.min_mov && FECHA.test(rango.min_mov) && rango.min_mov < hace30 ? rango.min_mov : hace30
  // Lo nuevo desde la última fecha guardada; si hay movimientos más viejos que lo guardado, desde ahí.
  const desde = rango?.max_c && rango.min_c && rango.min_c <= masViejo ? rango.max_c : masViejo
  const desdeIpc = rango?.max_i ?? desde.slice(0, 7)

  let r: { ok?: boolean; cotizaciones?: unknown[]; ipc?: unknown[] }
  const control = new AbortController()
  const espera = setTimeout(() => control.abort(), ESPERA_MS)
  try {
    const res = await fetch(`${URL_FUNCIONES}/cotizaciones`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ desde, desde_ipc: desdeIpc }), signal: control.signal,
    })
    r = await res.json()
  } catch (e) {
    console.warn('cotizaciones: sin conexión', e)
    return 'sin_conexion'
  } finally {
    clearTimeout(espera)
  }
  if (!r?.ok) return 'sin_conexion'

  // Solo datos validados entran al script (fechas, casas y números).
  const filasDolar = (Array.isArray(r.cotizaciones) ? r.cotizaciones : []).flatMap(x => {
    const f = x as { fecha?: unknown; casa?: unknown; compra?: unknown; venta?: unknown }
    const venta = numero(f.venta)
    if (typeof f.fecha !== 'string' || !FECHA.test(f.fecha) || !ES_CASA(f.casa) || venta === null) return []
    return [`(${textoSql(f.fecha)}, ${textoSql(f.casa)}, ${numero(f.compra) ?? 'NULL'}, ${venta})`]
  })
  const filasIpc = (Array.isArray(r.ipc) ? r.ipc : []).flatMap(x => {
    const f = x as { mes?: unknown; indice?: unknown }
    const indice = numero(f.indice)
    if (typeof f.mes !== 'string' || !MES.test(f.mes) || indice === null) return []
    return [`(${textoSql(f.mes)}, ${indice})`]
  })
  const sentencias: string[] = []
  for (let i = 0; i < filasDolar.length; i += 500) {
    sentencias.push(`INSERT OR REPLACE INTO cotizaciones (fecha, casa, compra, venta) VALUES ${filasDolar.slice(i, i + 500).join(', ')};`)
  }
  if (filasIpc.length) sentencias.push(`INSERT OR REPLACE INTO ipc (mes, indice) VALUES ${filasIpc.join(', ')};`)
  sentencias.push(`INSERT INTO configuracion (clave, valor) VALUES (${textoSql(CLAVE_DESCARGA)}, ${textoSql(hoy())})
    ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor;`)
  await ejecutarScript(db, sentencias)
  return 'actualizado'
}

/** Todo lo guardado, ordenado por fecha. */
export async function leerDatosConversion(): Promise<DatosConversion> {
  const db = await getDb()
  const [dolar, ipc] = await Promise.all([
    db.select<{ fecha: string; casa: string; venta: number }[]>('SELECT fecha, casa, venta FROM cotizaciones ORDER BY fecha'),
    db.select<IndiceIpc[]>('SELECT mes, indice FROM ipc ORDER BY mes'),
  ])
  const datos: DatosConversion = { dolar: { oficial: [], mep: [], blue: [] }, ipc }
  for (const f of dolar) if (ES_CASA(f.casa)) datos.dolar[f.casa].push({ fecha: f.fecha, venta: f.venta })
  return datos
}

/** La cotización más reciente guardada de un dólar (para sugerir en Multimoneda). */
export async function cotizacionMasReciente(casa: Casa): Promise<Cotizacion | null> {
  const db = await getDb()
  const f = await db.select<Cotizacion[]>('SELECT fecha, venta FROM cotizaciones WHERE casa = ? ORDER BY fecha DESC LIMIT 1', [casa])
  return f[0] ?? null
}
