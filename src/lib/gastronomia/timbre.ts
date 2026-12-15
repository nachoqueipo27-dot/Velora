import { RealtimeClient, type RealtimeChannel } from '@supabase/realtime-js'
import { URL_SUPABASE } from '../funcionesNube'

// El timbre del salón (55): Supabase avisa "algo cambió" por Realtime Broadcast, en un canal público
// con nombre secreto ("carta:<canal>", evento "cambio", sin datos; lo devuelve carta-pc estado). Al
// oírlo, el salón llama a `traer` enseguida (salon.ts junta varios timbres en 1 s).
//  - Se conecta con la clave PUBLICABLE del proyecto, que viene del build (VITE_SUPABASE_PUBLICABLE,
//    en .env.local o en los secretos del build; no va en el repo). Nunca con la clave de servicio.
//  - Sin la clave, no hay timbre: el sondeo de 60 s (20 s con El salón, Pedidos de la carta o
//    Comandas en vivo abiertos) sigue igual.
//  - 58: `alCambiar` avisa si está conectado (Comandas en vivo muestra "En vivo" o "cada 20 s").
//  - Si el canal se cae, el cliente se reconecta solo; además, cada minuto se revisa y, si no está
//    suscripto, se arma de nuevo.

const CLAVE = (import.meta.env.VITE_SUPABASE_PUBLICABLE as string | undefined)?.trim() || null

/** ¿Hay timbre en este build? (sin la clave publicable, solo el sondeo). */
export const hayTimbre = () => !!CLAVE

export function conectarTimbre(canal: string, evento: string, alSonar: () => void, alCambiar?: (conectado: boolean) => void): () => void {
  if (!CLAVE || !canal) return () => {}
  const cliente = new RealtimeClient(`${URL_SUPABASE}/realtime/v1`, { params: { apikey: CLAVE } })
  let ch: RealtimeChannel | null = null
  let suscripto = false
  let vivo = true
  const armar = () => {
    if (!vivo) return
    suscripto = false
    alCambiar?.(false)
    ch = cliente.channel(canal)
      .on('broadcast', { event: evento }, () => alSonar())
      .subscribe(estado => { suscripto = estado === 'SUBSCRIBED'; if (vivo) alCambiar?.(suscripto) })
  }
  armar()
  const revisar = setInterval(() => {
    if (!vivo || suscripto) return
    const viejo = ch
    ch = null
    void (viejo ? cliente.removeChannel(viejo) : Promise.resolve()).catch(() => {}).finally(armar)
  }, 60_000)
  return () => {
    vivo = false
    clearInterval(revisar)
    void (ch ? cliente.removeChannel(ch) : Promise.resolve()).catch(() => {}).finally(() => { void cliente.disconnect().catch(() => {}) })
  }
}
