// El lado de Supabase simulado (42): la función `conectores` con las mismas acciones
// (_shared/conectores-acciones.ts), las cuentas con sus tokens y conectores_eventos en memoria, y lo
// que hacen tn-webhook y ml-notificaciones cuando llega una orden o un cambio de producto.
import { atenderAccion, type DepsConectores, type EventoGuardado } from '../../../supabase/functions/_shared/conectores-acciones'
import { asegurarTokenML, ordenML, ordenTN, pedirTokensML, productoTN, itemML, type TipoConector } from '../../../supabase/functions/_shared/conectores-core'
import type { TiendanubeSim } from './tiendanube'
import type { MercadoLibreSim } from './mercadolibre'

interface Evento extends EventoGuardado { tipo: TipoConector; procesado: boolean }

export function crearServidor(tn: TiendanubeSim, ml: MercadoLibreSim) {
  const estado = {
    sinInternet: false,
    cuentas: new Map<TipoConector, { nombre: string; url: string; access: string; refresh: string | null; vence: number | null }>(),
    eventos: [] as Evento[],
  }
  let n = 0, version = 0

  const tokenML = async () => {
    const c = estado.cuentas.get('mercadolibre')!
    return asegurarTokenML({
      cuenta: { access: c.access, refresh: c.refresh, vence: c.vence }, ahora: Date.now(),
      renovar: refresh => pedirTokensML(ml.http, { grant_type: 'refresh_token', refresh_token: refresh, client_id: 'APP', client_secret: 'SECRETO' }),
      guardar: async t => { c.access = t.access_token; c.refresh = t.refresh_token ?? c.refresh; c.vence = Date.now() + (t.expires_in ?? 21600) * 1000 },
      releer: async () => ({ access: c.access, refresh: c.refresh, vence: c.vence }),
    })
  }

  const clienteTN = () => ({ http: tn.http, tienda: tn.tienda, token: estado.cuentas.get('tiendanube')!.access, agente: 'Velora pruebas', pausa: 1 })
  const clienteML = async () => ({ http: ml.http, token: await tokenML(), usuario: ml.usuario, pausa: 1 })

  const guardarEvento = async (tipo: TipoConector, recurso: 'orden' | 'producto' | 'cuenta', externo: string, datos: unknown) => {
    const ya = estado.eventos.find(e => e.tipo === tipo && e.recurso === recurso && e.externo === externo)
    if (ya) { ya.datos = datos; ya.version = `v${++version}`; ya.procesado = false; return }
    estado.eventos.push({ id: ++n, version: `v${++version}`, tipo, recurso, externo, datos, procesado: false })
  }

  const deps: DepsConectores = {
    esperaTN: 0,
    cuentas: async () => [...estado.cuentas.entries()].map(([tipo, c]) => ({ tipo, nombre: c.nombre, url: c.url, conectado_en: '2026-12-10T12:00:00Z' })),
    cliente: async tipo => (!estado.cuentas.has(tipo) ? null : tipo === 'tiendanube' ? { tn: clienteTN() } : { ml: await clienteML() }),
    eventosPendientes: async (tipo, limite) => estado.eventos.filter(e => e.tipo === tipo && !e.procesado).slice(0, limite).map(e => ({ id: e.id, version: e.version, recurso: e.recurso, externo: e.externo, datos: JSON.parse(JSON.stringify(e.datos)) })),
    confirmar: async lista => {
      let k = 0
      for (const x of lista) { const e = estado.eventos.find(y => y.id === x.id && y.version === x.version); if (e) { e.procesado = true; k++ } }
      return k
    },
    guardarEvento: (tipo, recurso, externo, datos) => guardarEvento(tipo, recurso, externo, datos),
    borrarCuenta: async tipo => { estado.cuentas.delete(tipo) },
  }

  return {
    estado,
    /** Lo que hace la app de Velora al llamar a una Edge Function (llamarConLicencia). */
    llamar: async (funcion: string, cuerpo: Record<string, unknown>) => {
      if (estado.sinInternet) return { ok: false, error: 'sin_conexion' }
      if (funcion !== 'conectores') return { ok: false, error: 'datos_invalidos' }
      return (await atenderAccion(cuerpo, deps)).cuerpo as { ok: boolean; error?: string }
    },
    /** El OAuth terminó: la cuenta queda conectada. */
    conectar(tipo: TipoConector) {
      if (tipo === 'tiendanube') estado.cuentas.set(tipo, { nombre: 'Almacén La Esquina', url: 'https://almacenlaesquina.mitiendanube.com', access: tn.token, refresh: null, vence: null })
      else estado.cuentas.set(tipo, { nombre: 'ALMACENLAESQUINA', url: 'https://perfil.mercadolibre.com.ar/ALMACENLAESQUINA', access: ml.access, refresh: ml.refresh, vence: Date.now() + 6 * 3600_000 })
    },
    /** Webhook de Tiendanube o notificación de Mercado Libre: se consulta y queda como evento. */
    async llegaOrden(tipo: TipoConector, id: string) {
      const o = tipo === 'tiendanube' ? await ordenTN(clienteTN(), id) : await ordenML(await clienteML(), id)
      await guardarEvento(tipo, 'orden', o.externo, o)
    },
    async llegaProducto(tipo: TipoConector, id: string) {
      const filas = tipo === 'tiendanube' ? await productoTN(clienteTN(), id) : await itemML(await clienteML(), id)
      await guardarEvento(tipo, 'producto', id, { filas })
    },
    tokenML,
  }
}
