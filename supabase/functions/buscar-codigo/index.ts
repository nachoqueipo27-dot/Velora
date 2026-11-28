// POST { token, id_equipo, codigo } → { ok, nombre: string | null, fuente?: 'velora' | 'off' }
// Nombre sugerido para un código que el comercio escaneó y no tiene cargado (desde 3.4.0).
// Primero la base compartida de Velora; si no está, Open Food Facts (desde acá, no desde la PC),
// con cache en `codigos_off` para no repetir consultas. Solo códigos de fabricante.
// Pide el token de licencia y el soporte al día; hay un límite de búsquedas por día.
import { clienteServicio, leerCuerpo, responder, servir, texto } from '../_shared/licencias.ts'
import { errorMP, verificarComercio } from '../_shared/mp.ts'
import { MAX_BUSQUEDAS_DIA, esCodigoFabricante, nombreLimpio } from '../_shared/codigos.ts'

const ESPERA_OFF_MS = 2500
/** Un "no lo tiene" se vuelve a preguntar a los 30 días (Open Food Facts suma productos). */
const REPREGUNTAR_MS = 30 * 24 * 3600_000
const CAMPOS_OFF = 'product_name,product_name_es,generic_name_es,brands,quantity'

// Sin acentos, espacios ni signos: «Coca Cola Original» ya contiene la marca «Coca-Cola».
const plano = (s: string) => s.normalize('NFD').toLowerCase().replace(/[^a-z0-9]/g, '')
const contiene = (a: string, b: string) => plano(a).includes(plano(b))

/** "Nombre Marca cantidad" con lo que traiga Open Food Facts, o null si no tiene nombre. */
async function consultarOFF(codigo: string): Promise<string | null> {
  const control = new AbortController()
  const espera = setTimeout(() => control.abort(), ESPERA_OFF_MS)
  try {
    const r = await fetch(`https://world.openfoodfacts.org/api/v2/product/${codigo}.json?fields=${CAMPOS_OFF}`, {
      signal: control.signal,
      headers: { Accept: 'application/json', 'User-Agent': 'Velora/3.4 (punto de venta para comercios)' },
    })
    if (r.status === 404) return null
    if (!r.ok) throw new Error(`Open Food Facts respondió ${r.status}`)
    const j = await r.json() as { status?: number; product?: Record<string, unknown> }
    if (j.status !== 1 || !j.product) return null
    const p = j.product
    const str = (v: unknown) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '')
    const base = str(p.product_name_es) || str(p.product_name) || str(p.generic_name_es)
    if (!base) return null
    const partes = [base]
    const marca = str(p.brands).split(',')[0]?.trim() ?? ''
    if (marca && !contiene(base, marca)) partes.push(marca)
    const cantidad = str(p.quantity)
    if (cantidad && cantidad.length <= 20 && !contiene(base, cantidad)) partes.push(cantidad)
    return nombreLimpio(partes.join(' '))
  } finally {
    clearTimeout(espera)
  }
}

servir(async req => {
  const db = clienteServicio()
  const cuerpo = await leerCuerpo(req)
  const c = await verificarComercio(db, cuerpo)
  if (c instanceof Response) return c
  const codigo = texto(cuerpo?.codigo, 20)
  if (!codigo || !esCodigoFabricante(codigo)) return responder({ ok: true, nombre: null })

  const { data: uso, error: eu } = await db.rpc('sumar_uso_codigos', { p_licencia: c.licenciaId, p_buscadas: 1, p_aportadas: 0 }).single()
  if (eu) throw eu
  if ((uso as { buscadas: number }).buscadas > MAX_BUSQUEDAS_DIA) return errorMP('demasiados_intentos')

  const { data: comp, error: ec } = await db.from('codigos_compartidos').select('nombre').eq('codigo', codigo).maybeSingle()
  if (ec) throw ec
  if (comp?.nombre) return responder({ ok: true, nombre: comp.nombre, fuente: 'velora' })

  const { data: cache, error: eo } = await db.from('codigos_off').select('nombre, consultado').eq('codigo', codigo).maybeSingle()
  if (eo) throw eo
  if (cache && (cache.nombre || Date.now() - Date.parse(cache.consultado) < REPREGUNTAR_MS)) {
    return responder(cache.nombre ? { ok: true, nombre: cache.nombre, fuente: 'off' } : { ok: true, nombre: null })
  }

  let nombre: string | null
  try {
    nombre = await consultarOFF(codigo)
  } catch (e) {
    // Sin respuesta de Open Food Facts: no se guarda nada, se puede volver a preguntar.
    console.error('open food facts', codigo, e instanceof Error ? e.message : e)
    return responder({ ok: true, nombre: null })
  }
  const { error: eg } = await db.from('codigos_off').upsert({ codigo, nombre, consultado: new Date().toISOString() }, { onConflict: 'codigo' })
  if (eg) console.error('codigos_off', eg)
  return responder(nombre ? { ok: true, nombre, fuente: 'off' } : { ok: true, nombre: null })
})
