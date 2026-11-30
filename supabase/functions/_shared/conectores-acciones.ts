// Acciones de la función `conectores` (42), PURAS: la base y las APIs llegan como dependencias.
// La Edge Function las conecta con Supabase; las pruebas, con los simuladores de scripts/sync.
//
//   estado                      → { cuentas: [{ tipo, nombre, url, conectado_en }] }
//   catalogo { tipo, cursor }   → { filas, cursor, total }   (una página)
//   publicar { tipo, cambios }  → { resultados }             (hasta 20 cambios por pedido)
//   eventos { tipo }            → { eventos }                (lo que llegó y la PC no confirmó)
//   confirmar { lista }         → { confirmados }            (lista: [{ id, version }])
//   sincronizar { tipo, desde } → { ordenes }                (vuelve a traer las órdenes recientes)
//   desconectar { tipo }        → {}
import {
  ErrorApi, catalogoML, catalogoTN, ordenesRecientesML, ordenesRecientesTN, publicarML, publicarTN,
  type CambioOnline, type ClienteML, type ClienteTN, type TipoConector,
} from './conectores-core.ts'

export interface EventoGuardado { id: number; version: string; recurso: string; externo: string; datos: unknown }

export interface DepsConectores {
  cuentas: () => Promise<{ tipo: TipoConector; nombre: string | null; url: string | null; conectado_en: string }[]>
  cliente: (tipo: TipoConector) => Promise<{ tn?: ClienteTN; ml?: ClienteML } | null>
  eventosPendientes: (tipo: TipoConector, limite: number) => Promise<EventoGuardado[]>
  confirmar: (lista: { id: number; version: string }[]) => Promise<number>
  guardarEvento: (tipo: TipoConector, recurso: 'orden', externo: string, datos: unknown) => Promise<void>
  borrarCuenta: (tipo: TipoConector) => Promise<void>
  /** Pausa entre pedidos a Tiendanube (límite: 2 por segundo). 0 en las pruebas. */
  esperaTN?: number
}

export type RespuestaAccion = { estado: number; cuerpo: Record<string, unknown> }
const bien = (c: Record<string, unknown> = {}): RespuestaAccion => ({ estado: 200, cuerpo: { ok: true, ...c } })
const mal = (error: string, estado: number, extra: Record<string, unknown> = {}): RespuestaAccion => ({ estado, cuerpo: { ok: false, error, ...extra } })

const esTipo = (v: unknown): v is TipoConector => v === 'tiendanube' || v === 'mercadolibre'

function cambioValido(x: any): x is CambioOnline {
  return x && typeof x.clave === 'string' && typeof x.externo === 'string' && /^[0-9A-Za-z_-]{1,40}$/.test(x.externo)
    && typeof x.variante === 'string' && /^[0-9A-Za-z_-]{0,40}$/.test(x.variante)
    && (x.stock === undefined || (typeof x.stock === 'number' && Number.isFinite(x.stock)))
    && (x.precio === undefined || (Number.isInteger(x.precio) && x.precio > 0))
}

export async function atenderAccion(cuerpo: Record<string, unknown> | null, d: DepsConectores): Promise<RespuestaAccion> {
  const accion = String(cuerpo?.accion ?? '')
  try {
    if (accion === 'estado') return bien({ cuentas: await d.cuentas() })
    if (accion === 'confirmar') {
      const lista = Array.isArray(cuerpo?.lista) ? (cuerpo!.lista as any[]).filter(x => Number.isInteger(x?.id) && typeof x?.version === 'string').slice(0, 200) : []
      return bien({ confirmados: await d.confirmar(lista) })
    }
    const tipo = cuerpo?.tipo
    if (!esTipo(tipo)) return mal('datos_invalidos', 400)
    if (accion === 'desconectar') { await d.borrarCuenta(tipo); return bien() }
    if (accion === 'eventos') return bien({ eventos: await d.eventosPendientes(tipo, 50) })

    const c = await d.cliente(tipo)
    if (!c || (!c.tn && !c.ml)) return mal('no_conectado', 409)
    if (accion === 'catalogo') {
      const cursor = typeof cuerpo?.cursor === 'string' ? cuerpo.cursor : null
      return bien(c.tn ? await catalogoTN(c.tn, cursor) : await catalogoML(c.ml!, cursor))
    }
    if (accion === 'publicar') {
      const cambios = Array.isArray(cuerpo?.cambios) ? (cuerpo!.cambios as unknown[]) : []
      if (!cambios.length || cambios.length > 20 || !cambios.every(cambioValido)) return mal('datos_invalidos', 400)
      return bien({ resultados: c.tn ? await publicarTN(c.tn, cambios, d.esperaTN ?? 350) : await publicarML(c.ml!, cambios) })
    }
    if (accion === 'sincronizar') {
      const desde = typeof cuerpo?.desde === 'string' && !isNaN(Date.parse(cuerpo.desde)) ? cuerpo.desde : new Date(Date.now() - 2 * 86400_000).toISOString()
      const ordenes = c.tn ? await ordenesRecientesTN(c.tn, desde) : await ordenesRecientesML(c.ml!, desde)
      for (const o of ordenes) await d.guardarEvento(tipo, 'orden', o.externo, o)
      return bien({ ordenes: ordenes.length })
    }
    return mal('datos_invalidos', 400)
  } catch (e) {
    if (e instanceof ErrorApi) return mal('api_error', 502, { status: e.status })
    throw e
  }
}
