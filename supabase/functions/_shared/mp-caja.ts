// Sucursal y caja (store/POS) de Mercado Pago para los QR del comercio.
//  - Desde 3.2.0 la sucursal se crea con la dirección real del local (Configuración → Datos del
//    negocio, o la que se carga en el conector). Sin dirección no se inventa ninguna: SinSucursal.
//  - Si la sucursal ya existe (también las creadas antes con la dirección de referencia), se
//    actualiza con PUT. Si Mercado Pago rechaza la dirección, DireccionRechazada trae la lista de
//    valores que acepta (Mercado Pago la manda en el mensaje del error).
//  - La caja se crea una vez (o se reusa si ya existe).
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2'
import { ErrorApiMP, mpFetch, type CuentaMP, type PcMP } from './mp.ts'

export interface Ubicacion { calle: string; numero: string; localidad: string; provincia: string }

/** La cuenta todavía no tiene sucursal y no se mandó la dirección del local. */
export class SinSucursal extends Error { constructor() { super('Falta la dirección del local') } }

/** Mercado Pago no aceptó la dirección. `opciones`: los valores válidos del campo, si los informó. */
export class DireccionRechazada extends Error {
  constructor(public campo: 'localidad' | 'provincia' | null, public opciones: string[], mensaje: string) { super(mensaje) }
}

// Centro de cada provincia (respaldo si no se encuentra la localidad). Nombres como los acepta
// Mercado Pago (state_name); `georef`: el nombre en la API de georreferenciación del Estado.
const PROVINCIAS: Record<string, { georef: string; lat: number; lon: number }> = {
  'Capital Federal':     { georef: 'Ciudad Autónoma de Buenos Aires', lat: -34.614, lon: -58.446 },
  'Buenos Aires':        { georef: 'Buenos Aires', lat: -36.677, lon: -60.558 },
  'Catamarca':           { georef: 'Catamarca', lat: -27.336, lon: -66.948 },
  'Chaco':               { georef: 'Chaco', lat: -26.387, lon: -60.765 },
  'Chubut':              { georef: 'Chubut', lat: -43.789, lon: -68.527 },
  'Córdoba':             { georef: 'Córdoba', lat: -32.145, lon: -63.802 },
  'Corrientes':          { georef: 'Corrientes', lat: -28.774, lon: -57.801 },
  'Entre Ríos':          { georef: 'Entre Ríos', lat: -32.059, lon: -59.201 },
  'Formosa':             { georef: 'Formosa', lat: -24.895, lon: -59.932 },
  'Jujuy':               { georef: 'Jujuy', lat: -23.320, lon: -65.764 },
  'La Pampa':            { georef: 'La Pampa', lat: -37.135, lon: -65.448 },
  'La Rioja':            { georef: 'La Rioja', lat: -29.685, lon: -67.182 },
  'Mendoza':             { georef: 'Mendoza', lat: -34.630, lon: -68.583 },
  'Misiones':            { georef: 'Misiones', lat: -26.875, lon: -54.652 },
  'Neuquén':             { georef: 'Neuquén', lat: -38.642, lon: -70.120 },
  'Río Negro':           { georef: 'Río Negro', lat: -40.405, lon: -67.230 },
  'Salta':               { georef: 'Salta', lat: -24.299, lon: -64.814 },
  'San Juan':            { georef: 'San Juan', lat: -30.866, lon: -68.888 },
  'San Luis':            { georef: 'San Luis', lat: -33.761, lon: -66.025 },
  'Santa Cruz':          { georef: 'Santa Cruz', lat: -48.816, lon: -69.956 },
  'Santa Fe':            { georef: 'Santa Fe', lat: -30.709, lon: -60.951 },
  'Santiago del Estero': { georef: 'Santiago del Estero', lat: -27.783, lon: -63.253 },
  'Tierra del Fuego':    { georef: 'Tierra del Fuego, Antártida e Islas del Atlántico Sur', lat: -54.807, lon: -68.307 },
  'Tucumán':             { georef: 'Tucumán', lat: -26.948, lon: -65.365 },
}

/** Latitud y longitud de la localidad (Mercado Pago las usa para los impuestos). Se pide solo la
 *  localidad, nunca la calle, a la API pública de georreferenciación; si no responde, el centro
 *  de la provincia. */
async function coordenadas(u: Ubicacion): Promise<{ latitude: number; longitude: number }> {
  const prov = PROVINCIAS[u.provincia]
  try {
    const q = new URLSearchParams({ nombre: u.localidad, campos: 'centroide', max: '1', ...(prov ? { provincia: prov.georef } : {}) })
    const r = await fetch(`https://apis.datos.gob.ar/georef/api/localidades?${q}`, { signal: AbortSignal.timeout(4000) })
    const c = r.ok ? (await r.json())?.localidades?.[0]?.centroide : null
    if (c && Number.isFinite(c.lat) && Number.isFinite(c.lon)) return { latitude: +c.lat.toFixed(5), longitude: +c.lon.toFixed(5) }
  } catch (e) { console.error('georef', e) }
  return { latitude: prov?.lat ?? -34.614, longitude: prov?.lon ?? -58.446 }
}

/** Todos los textos de un cuerpo de error (message, cause[].description, …). */
function textos(v: unknown, out: string[] = []): string[] {
  if (typeof v === 'string') out.push(v)
  else if (Array.isArray(v)) v.forEach(x => textos(x, out))
  else if (v && typeof v === 'object') Object.values(v).forEach(x => textos(x, out))
  return out
}

/** Un 400 de Mercado Pago con la dirección → DireccionRechazada (con los valores válidos). */
function comoRechazo(e: unknown): unknown {
  if (!(e instanceof ErrorApiMP) || e.status !== 400) return e
  const todo = textos(e.cuerpo).join(' | ')
  const m = /location\.(city_name|state_name)[^|]*?valid values are:\s*([^|]+)/i.exec(todo)
  const campo = m ? (m[1] === 'state_name' ? 'provincia' : 'localidad') : /city_name/.test(todo) ? 'localidad' : /state_name/.test(todo) ? 'provincia' : null
  const opciones = m ? m[2].split(',').map(s => s.trim().replace(/\.$/, '')).filter(Boolean).slice(0, 500) : []
  return new DireccionRechazada(campo, opciones, todo.slice(0, 400))
}

/**
 * Deja la cuenta con sucursal y caja y devuelve el external_id de la caja (para las órdenes QR).
 * Con `ubicacion`, crea la sucursal con esa dirección o actualiza la que ya existe.
 */
export async function asegurarCaja(db: SupabaseClient, cuenta: CuentaMP, token: string, op?: { ubicacion: Ubicacion; nombre: string }, pc?: PcMP): Promise<string> {
  // Multi-local (3.8.0): una sucursal por local y una caja por PC.
  if (pc?.multilocal && pc.localId && pc.dispositivoId) return asegurarCajaDePc(db, cuenta, token, pc, op)
  if (!op && cuenta.external_pos_id && cuenta.pos_id) return cuenta.external_pos_id
  const uid = cuenta.mp_user_id
  const externo = `VELORA${cuenta.licencia_id}`
  let storeId: string | null = cuenta.store_id
  if (!storeId) {
    try {
      const s = await mpFetch<any>(token, `/users/${uid}/stores/search?external_id=${externo}`)
      storeId = s?.results?.[0]?.id ? String(s.results[0].id) : null
    } catch (e) {
      // 404 store_not_found: todavía no hay ninguna sucursal.
      if (!(e instanceof ErrorApiMP) || e.status !== 404) throw e
    }
  }
  if (!storeId && !op) throw new SinSucursal()
  if (op) {
    const { latitude, longitude } = await coordenadas(op.ubicacion)
    const location = {
      street_name: op.ubicacion.calle, street_number: op.ubicacion.numero,
      city_name: op.ubicacion.localidad, state_name: op.ubicacion.provincia, latitude, longitude,
    }
    try {
      if (storeId) {
        await mpFetch<any>(token, `/users/${uid}/stores/${storeId}`, { method: 'PUT', body: JSON.stringify({ name: op.nombre, external_id: externo, location }) })
      } else {
        const nueva = await mpFetch<any>(token, `/users/${uid}/stores`, { method: 'POST', body: JSON.stringify({ name: op.nombre, external_id: externo, location }) })
        storeId = String(nueva.id)
      }
    } catch (e) { throw comoRechazo(e) }
    const { error } = await db.from('mp_cuentas').update({ store_id: storeId, actualizado_en: new Date().toISOString() }).eq('id', cuenta.id)
    if (error) throw error
    if (cuenta.external_pos_id && cuenta.pos_id) return cuenta.external_pos_id
  }
  const externoPos = `${externo}CAJA1`
  let posId: string | null = null
  try {
    const p = await mpFetch<any>(token, `/pos?external_id=${externoPos}`)
    posId = p?.results?.[0]?.id ? String(p.results[0].id) : null
  } catch (e) {
    if (!(e instanceof ErrorApiMP) || e.status !== 404) throw e
  }
  if (!posId) {
    try {
      const p = await mpFetch<any>(token, '/pos', {
        method: 'POST', idempotencia: crypto.randomUUID(),
        body: JSON.stringify({ name: 'Caja 1', store_id: Number(storeId), external_store_id: externo, external_id: externoPos, fixed_amount: true, category: 621102 }),
      })
      posId = String(p.id)
    } catch (e) {
      if (!(e instanceof ErrorApiMP)) throw e
      console.error('pos v1', JSON.stringify(e.cuerpo))
      if (e.status === 409) {
        // Ya existe (point_of_sale_exists): se busca de nuevo.
        const p = await mpFetch<any>(token, `/pos?external_id=${externoPos}`)
        posId = p?.results?.[0]?.id ? String(p.results[0].id) : null
      }
      if (!posId) {
        // Formato nuevo (v2) si el anterior no lo acepta.
        const p = await mpFetch<any>(token, '/v2/pos', {
          method: 'POST', idempotencia: crypto.randomUUID(),
          body: JSON.stringify({ name: 'Caja 1', store_id: String(storeId), external_id: externoPos, config: { qr: { operating_mode: 'pdv' } } }),
        })
        posId = String(p.id)
      }
    }
  }
  const { error } = await db.from('mp_cuentas').update({ store_id: storeId, pos_id: posId, external_pos_id: externoPos }).eq('id', cuenta.id)
  if (error) throw error
  return externoPos
}

// ── Multi-local (3.8.0): una sucursal por local y una caja por PC ───────────────

/** Crea (o actualiza) la sucursal en Mercado Pago con la dirección; devuelve su id. */
async function guardarSucursalMP(token: string, uid: string, storeId: string | null, externo: string, op: { ubicacion: Ubicacion; nombre: string }): Promise<string> {
  const { latitude, longitude } = await coordenadas(op.ubicacion)
  const location = {
    street_name: op.ubicacion.calle, street_number: op.ubicacion.numero,
    city_name: op.ubicacion.localidad, state_name: op.ubicacion.provincia, latitude, longitude,
  }
  try {
    if (storeId) {
      await mpFetch<any>(token, `/users/${uid}/stores/${storeId}`, { method: 'PUT', body: JSON.stringify({ name: op.nombre, external_id: externo, location }) })
      return storeId
    }
    const nueva = await mpFetch<any>(token, `/users/${uid}/stores`, { method: 'POST', body: JSON.stringify({ name: op.nombre, external_id: externo, location }) })
    return String(nueva.id)
  } catch (e) { throw comoRechazo(e) }
}

/** Busca o crea la caja (POS) con ese external_id en la sucursal; devuelve su id. */
async function posDeSucursal(token: string, storeId: string, externoStore: string, externoPos: string, nombre: string): Promise<string> {
  const buscar = async () => {
    try {
      const p = await mpFetch<any>(token, `/pos?external_id=${externoPos}`)
      return p?.results?.[0]?.id ? String(p.results[0].id) : null
    } catch (e) { if (!(e instanceof ErrorApiMP) || e.status !== 404) throw e; return null }
  }
  const ya = await buscar()
  if (ya) return ya
  try {
    const p = await mpFetch<any>(token, '/pos', {
      method: 'POST', idempotencia: crypto.randomUUID(),
      body: JSON.stringify({ name: nombre, store_id: Number(storeId), external_store_id: externoStore, external_id: externoPos, fixed_amount: true, category: 621102 }),
    })
    return String(p.id)
  } catch (e) {
    if (!(e instanceof ErrorApiMP)) throw e
    if (e.status === 409) { const otra = await buscar(); if (otra) return otra }
    const p = await mpFetch<any>(token, '/v2/pos', {
      method: 'POST', idempotencia: crypto.randomUUID(),
      body: JSON.stringify({ name: nombre, store_id: String(storeId), external_id: externoPos, config: { qr: { operating_mode: 'pdv' } } }),
    })
    return String(p.id)
  }
}

/**
 * La caja de Mercado Pago de esta PC (y la sucursal de su local), con multi-local. La primera PC
 * que lo pide conserva la sucursal y la caja que ya tenía la cuenta (CAJA1); las demás crean la
 * suya: la sucursal del local necesita su dirección (si falta, SinSucursal y la app la pide).
 */
async function asegurarCajaDePc(db: SupabaseClient, cuenta: CuentaMP, token: string, pc: PcMP, op?: { ubicacion: Ubicacion; nombre: string }): Promise<string> {
  const uid = cuenta.mp_user_id
  const lic = cuenta.licencia_id
  const { data: caja, error: e0 } = await db.from('mp_cajas').select('external_pos_id').eq('dispositivo_id', pc.dispositivoId).maybeSingle()
  if (e0) throw e0
  if (caja && !op) return caja.external_pos_id

  // Sucursal del local.
  const [{ data: suc, error: e1 }, { count: sucursales, error: e2 }] = await Promise.all([
    db.from('mp_sucursales').select('store_id, external_id').eq('local_id', pc.localId).maybeSingle(),
    db.from('mp_sucursales').select('id', { count: 'exact', head: true }).eq('licencia_id', lic),
  ])
  if (e1) throw e1
  if (e2) throw e2
  let storeId = suc?.store_id ?? null
  let externoStore = suc?.external_id ?? null
  if (!storeId && !sucursales && cuenta.store_id) {
    // La primera: se adopta la sucursal que ya tenía la cuenta.
    storeId = cuenta.store_id; externoStore = `VELORA${lic}`
  }
  if (!storeId && !op) {
    // 3.9.0: si el local tiene su dirección de Mercado Pago (se pide al crearlo), la sucursal se
    // crea sola, sin pedirla en medio de una venta.
    const { data: loc } = await db.from('locales').select('nombre, direccion_mp').eq('id', pc.localId).maybeSingle()
    const d = loc?.direccion_mp as Ubicacion | null | undefined
    if (d?.calle && d.numero && d.localidad && d.provincia) op = { ubicacion: d, nombre: `Velora · ${loc!.nombre}`.slice(0, 60) }
  }
  if (!storeId && !op) throw new SinSucursal()
  externoStore ??= `VELORA${lic}L${String(pc.localId).replace(/-/g, '').slice(0, 8).toUpperCase()}`
  if (op) storeId = await guardarSucursalMP(token, uid, storeId, externoStore, op)
  if (!suc) {
    const { error } = await db.from('mp_sucursales').insert({ licencia_id: lic, local_id: pc.localId, store_id: storeId, external_id: externoStore })
    if (error && error.code !== '23505') throw error
  } else if (op && storeId !== suc.store_id) {
    const { error } = await db.from('mp_sucursales').update({ store_id: storeId }).eq('local_id', pc.localId)
    if (error) throw error
  }
  if (caja) return caja.external_pos_id

  // Caja de esta PC.
  const { count: cajas, error: e3 } = await db.from('mp_cajas').select('id', { count: 'exact', head: true }).eq('licencia_id', lic)
  if (e3) throw e3
  let posId: string, externoPos: string
  if (!cajas && cuenta.pos_id && cuenta.external_pos_id && storeId === cuenta.store_id) {
    posId = cuenta.pos_id; externoPos = cuenta.external_pos_id // la primera PC conserva CAJA1
  } else {
    externoPos = `VELORA${lic}PC${pc.dispositivoId}`
    posId = await posDeSucursal(token, storeId!, externoStore, externoPos, await nombreCajaMP(db, pc.dispositivoId))
  }
  const { error: e4 } = await db.from('mp_cajas').insert({ licencia_id: lic, dispositivo_id: pc.dispositivoId, local_id: pc.localId, pos_id: posId, external_pos_id: externoPos })
  if (e4 && e4.code !== '23505') throw e4
  return externoPos
}

/** "Local Centro · Caja 2" (o el nombre de la PC si todavía no tiene número). */
async function nombreCajaMP(db: SupabaseClient, dispositivoId: number): Promise<string> {
  const { data: d } = await db.from('dispositivos').select('*').eq('id', dispositivoId).maybeSingle()
  const { data: l } = d?.local_id ? await db.from('locales').select('nombre').eq('id', d.local_id).maybeSingle() : { data: null }
  const caja = d?.nro_caja ? `Caja ${d.nro_caja}` : d?.alias ?? d?.nombre_equipo ?? 'Caja'
  return (l?.nombre ? `${l.nombre} · ${caja}` : caja).slice(0, 60)
}

/**
 * Al renombrar una PC, cambiar su número o renombrar su local: el nombre de su caja en Mercado
 * Pago. Si la PC no tiene caja de MP o la cuenta no está conectada, no hace nada. Si Mercado Pago
 * no deja renombrarla, queda el nombre anterior (se registra el error y la caja sigue andando).
 */
export async function renombrarCajaMP(db: SupabaseClient, licenciaId: number, dispositivoId: number): Promise<void> {
  const { data: caja } = await db.from('mp_cajas').select('pos_id').eq('dispositivo_id', dispositivoId).maybeSingle()
  if (!caja?.pos_id) return
  const { cuentaConToken } = await import('./mp.ts')
  const cc = await cuentaConToken(db, { licenciaId })
  if (!cc) return
  const nombre = await nombreCajaMP(db, dispositivoId)
  try {
    await mpFetch<any>(cc.token, `/pos/${caja.pos_id}`, { method: 'PUT', body: JSON.stringify({ name: nombre }) })
  } catch (e) {
    console.error('Mercado Pago no dejó renombrar la caja', caja.pos_id, e instanceof ErrorApiMP ? JSON.stringify(e.cuerpo) : e)
  }
}
