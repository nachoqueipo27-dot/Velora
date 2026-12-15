import { exigirEditar } from '../permisos'
import { registrarActividad } from '../registrarActividad'
import { leerInfoCajas } from '../miCaja'
import { esMultilocal } from '../alcance'
import { esPublicador, mensajeError } from '../agenda/reservasOnline'
import { publicarCatalogoPronto } from '../catalogo/publicar'
import {
  armarMods, cambiarGuardadoCarta, completarCarta, diaCarta, estadoCarta, guardarCartaRemoto, leerGuardadoCarta, limpiarSugerencias,
  normalizarEstaciones, publicarAgotadosAhora, publicarModsRemoto, useCartaOnline, type ConfigCarta, type GuardadoCarta, type LocalCarta,
} from './cartaOnline'
import { guardarConfigGastronomia, leerConfigGastronomia } from './config'
import { guardarEstacionesPC, type EstacionesPC } from './estaciones'

// Carta online (54): cuándo se publica y quién.
//  - Platos y categorías: con el catálogo (publicar.ts, catalogo-pc → publicar, una publicación a la
//    vez). Después de cada publicación de productos, publicar.ts manda lo agotado (porque
//    `publicar` vuelve a dejar todo sin agotar).
//  - Opciones de los platos (carta-pc → publicar): las de los grupos que usa algún plato de la carta,
//    solo si cambiaron (huella), y después lo agotado.
//  - Todo: al guardar las pantallas, al abrir la app y a las 05:00 (cuando además se borran las
//    sugerencias de ayer). Cada 5 minutos, lo que haya cambiado.
//  - Agotados y sugeridos: a los 3 s de cambiarlos.
//  - Solo con la carta activa y en la PC que publica (esPublicador: la caja de número más bajo del local).

async function huellaDe(v: unknown): Promise<string> {
  const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(v)))
  return Array.from(new Uint8Array(h).slice(0, 16), b => b.toString(16).padStart(2, '0')).join('')
}

const anotarError = (e: unknown) => useCartaOnline.setState({ error: e instanceof Error ? e.message : mensajeError(undefined) })

let corriendo: Promise<void> | null = null
let pedidoDeNuevo = false
let forzarProxima = false

/** Publica ya las opciones de los platos (si cambiaron, o todo con `forzado`) y lo agotado. Una a la vez. */
export function publicarCartaAhora(forzado = false): Promise<void> {
  if (forzado) forzarProxima = true
  if (corriendo) { pedidoDeNuevo = true; return corriendo }
  corriendo = (async () => {
    do {
      pedidoDeNuevo = false
      const forzar = forzarProxima
      forzarProxima = false
      const g = await leerGuardadoCarta()
      if (!g.activa || !(await esPublicador())) return
      const mods = await armarMods()
      const huella = await huellaDe(mods)
      if (forzar || huella !== g.huellaMods) await publicarModsRemoto(mods)
      await publicarAgotadosAhora()
      await cambiarGuardadoCarta(k => ({ ...k, huellaMods: huella, publicadoEn: new Date().toISOString() }))
      useCartaOnline.setState({ error: null })
    } while (pedidoDeNuevo)
  })().catch(anotarError).finally(() => { corriendo = null })
  return corriendo
}

let relojTodo: ReturnType<typeof setTimeout> | null = null
/** Publica todo (platos, categorías, opciones y agotados) a los `demoraMs`. */
export function publicarTodoCartaPronto(demoraMs = 0): void {
  if (relojTodo) clearTimeout(relojTodo)
  relojTodo = setTimeout(() => {
    relojTodo = null
    void (async () => {
      const g = await leerGuardadoCarta()
      if (!g.activa) return
      publicarCatalogoPronto(['categorias', 'productos'], 0, true)
      await publicarCartaAhora(true)
    })().catch(anotarError)
  }, demoraMs)
}

const relojes: Partial<Record<'agotados' | 'sugeridos', ReturnType<typeof setTimeout>>> = {}
/**
 * Agotado y sugerido: se publican a los 3 s, sin tocar Guardar. Lo agotado va solo (carta-pc
 * agotados); las sugerencias son el `destacado` de los platos, así que van con los productos (y
 * después, lo agotado).
 */
export function cambioEnVivo(que: 'agotados' | 'sugeridos'): void {
  if (!useCartaOnline.getState().activa) return
  if (que === 'sugeridos') { publicarCatalogoPronto(['productos'], 3_000); return }
  if (relojes.agotados) clearTimeout(relojes.agotados)
  relojes.agotados = setTimeout(() => {
    relojes.agotados = undefined
    void publicarAgotadosAhora().then(() => useCartaOnline.setState({ error: null })).catch(anotarError)
  }, 3_000)
}

// ── La pantalla ──────────────────────────────────────────────────────────────

/**
 * Guarda en Supabase lo que cambió de la configuración (activar, la portada, carta_config) y lo
 * deja en esta PC, junto con lo que vive solo acá (turnos, motivos, propinas elegidas…). Con la
 * carta activa, publica todo. Devuelve la ficha como quedó.
 */
export async function guardarCarta(
  cambio: Parameters<typeof guardarCartaRemoto>[0],
  local: Partial<Pick<GuardadoCarta, 'porHorario' | 'turnos' | 'avisosDemora' | 'motivos' | 'propina'>> = {},
  accion = 'Guardó la carta online',
): Promise<LocalCarta> {
  exigirEditar('configuracion')
  const l = await guardarCartaRemoto(cambio)
  await cambiarGuardadoCarta(k => ({ ...k, ...local, local: l, activa: l.carta_activa }))
  await registrarActividad({ modulo: 'Configuración', accion, detalle: l.url ?? undefined })
  if (l.carta_activa) publicarTodoCartaPronto(0)
  return l
}

/**
 * 58: Configuración → Gastronomía → Estaciones. Guarda en esta PC las impresoras y colores y por qué
 * estación sale cada categoría; después publica en carta_config las estaciones, los otros tiempos y
 * lo que ve el cliente (sobre la configuración que tiene Supabase, para no pisar nada). Si cambió la
 * estación de alguna categoría, vuelve a publicar los platos (su `sector` es el uid de la estación).
 * Las categorías de una estación que se sacó pasan a Cocina.
 */
export async function guardarEstaciones(d: {
  estaciones: ConfigCarta['estaciones']
  tiempos: ConfigCarta['tiempos']
  cliente: ConfigCarta['cliente']
  categorias: Record<string, string>
  pc: EstacionesPC
}): Promise<LocalCarta> {
  exigirEditar('configuracion')
  const estaciones = normalizarEstaciones(d.estaciones)
  const uids = estaciones.map(e => e.uid)
  const categorias = Object.fromEntries(Object.entries(d.categorias).map(([k, u]) => [k, uids.includes(u) ? u : 'cocina']))
  const antes = (await leerConfigGastronomia()).categorias ?? {}
  const cambio = Object.keys({ ...antes, ...categorias }).some(k => (antes[k] ?? 'cocina') !== (categorias[k] ?? 'cocina'))
  await guardarConfigGastronomia({ categorias })
  // Si cambió alguna categoría, los platos se vuelven a publicar aunque falle lo de Supabase de abajo.
  if (cambio && (await leerGuardadoCarta()).activa) publicarCatalogoPronto(['productos'], 0, true)
  await guardarEstacionesPC({
    impresoras: Object.fromEntries(uids.map(u => [u, d.pc.impresoras[u] ?? null])),
    colores: Object.fromEntries(uids.filter(u => d.pc.colores[u]).map(u => [u, d.pc.colores[u]])),
  })
  const { local } = await estadoCarta()
  // Con la carta activa, guardarCarta publica todo (también los platos con su estación).
  return guardarCarta({ carta_config: { ...completarCarta(local.carta_config), estaciones, tiempos: d.tiempos, cliente: d.cliente } }, {}, 'Guardó las estaciones')
}

/** Mira en Supabase si la carta sigue activa (multi-local: la pudo activar otra PC). */
export async function refrescarCarta(): Promise<GuardadoCarta> {
  const g = await leerGuardadoCarta()
  if (!(await esPublicador())) return g
  // Con 1 PC solo se activa desde esta PC: sin activarla, no se le pregunta nada a Supabase.
  if (!g.activa && !esMultilocal(await leerInfoCajas())) return g
  const { local } = await estadoCarta()
  return cambiarGuardadoCarta(k => ({ ...k, local, activa: local.carta_activa }))
}

/** Si ya pasaron las 05:00 de un día nuevo: borra las sugerencias de ayer y publica todo. */
async function mananaNueva(ahora = new Date()): Promise<void> {
  const hoy = diaCarta(ahora)
  const g = await leerGuardadoCarta()
  if (g.diaSugerencias === hoy) return
  await cambiarGuardadoCarta(k => ({ ...k, diaSugerencias: hoy }))
  await limpiarSugerencias(ahora)
  if (g.activa) publicarTodoCartaPronto(0)
}

/**
 * Arranca la carta online (App, con la licencia activa): al abrir, mira si sigue activa, borra las
 * sugerencias viejas y publica todo; cada minuto se fija si son las 05:00 de un día nuevo; cada 5
 * minutos, publica lo que cambió. Devuelve con qué pararla.
 */
export function iniciarCartaOnline(): () => void {
  let vivo = true
  void (async () => {
    const g = await leerGuardadoCarta()
    useCartaOnline.setState({ activa: g.activa, publicadoEn: g.publicadoEn, ingles: !!g.local?.carta_config.pedidos.ingles })
    const r = await refrescarCarta().catch(e => { anotarError(e); return g })
    if (!vivo) return
    await cambiarGuardadoCarta(k => ({ ...k, diaSugerencias: diaCarta() }))
    await limpiarSugerencias()
    if (r.activa) publicarTodoCartaPronto(0)
  })().catch(anotarError)

  const t1 = setInterval(() => { void mananaNueva().catch(anotarError) }, 60_000)
  const t2 = setInterval(() => {
    void (async () => {
      const g = await refrescarCarta()
      if (!g.activa) return
      publicarCatalogoPronto(['categorias', 'productos'], 0)
      await publicarCartaAhora()
    })().catch(anotarError)
  }, 5 * 60_000)
  return () => { vivo = false; clearInterval(t1); clearInterval(t2) }
}
