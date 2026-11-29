import { alcanceEfectivo, esMultilocal, esPcDeCasa, useAlcanceStore, type Pantalla } from '../alcance'
import { leerInfoCajas, nombreLocal } from '../miCaja'
import { useAuthGlobalStore } from '../../store/authGlobalStore'

// 39d · Los turnos (citas, sus servicios, señas, lista de espera y bloqueos) viajan a TODAS las PCs
// de la licencia: el dueño los ve desde cualquier local. Lo que ve cada uno se filtra en la consulta,
// con el alcance de la Agenda (lib/alcance, pantalla 'agenda') o el de Reportes:
//  - cajas y profesionales: solo su local (alcanceEfectivo lo fuerza aunque pidan otro);
//  - el dueño, o una PC de un local "Casa": "Todos los locales / Local Centro / …".
// Un turno sin local (cargado con 1 PC o antes de multi-local) se ve en todos.
// Crear o mover: solo turnos del local de esta PC, salvo el dueño con el selector en otro local.
// Cobrar: siempre en una caja del local del turno (la venta es de esa caja).

const ID = /^[0-9a-z-]{1,80}$/i
const lit = (s: string) => { if (!ID.test(s)) throw new Error('Local inválido.'); return `'${s}'` }
const esDueno = () => useAuthGlobalStore.getState().usuario?.esAdminGeneral ?? false

/** El alcance, al día con la caja y el local de esta PC (cambian al primer contacto con el servidor). */
async function estado() {
  const s = useAlcanceStore.getState()
  const ahora = await leerInfoCajas().catch(() => null)
  if (!s.info || (ahora && (ahora.yo !== s.info.yo || ahora.localId !== s.info.localId || ahora.locales.length !== s.info.locales.length))) await s.cargar()
  return useAlcanceStore.getState()
}

/** El local que se mira en la Agenda (o en Reportes): null = todos los locales, o licencia de 1 PC. */
export async function localVisto(p: Pantalla = 'agenda'): Promise<string | null> {
  const s = await estado()
  if (!esMultilocal(s.info)) return null
  const a = alcanceEfectivo(p, s)
  return a.tipo === 'todos' ? null : a.localId
}

/** Condición SQL de los turnos de un local (alias.local_origen); '1' para todos. */
export const sqlTurnosDelLocal = (local: string | null, alias = 'c') =>
  local ? `(${alias}.local_origen IS NULL OR ${alias}.local_origen = ${lit(local)})` : '1'

/** El local de esta PC con multi-local (null con 1 PC). */
export async function miLocalTurnos(): Promise<string | null> {
  const s = await estado()
  return esMultilocal(s.info) ? s.info!.localId : null
}

/** "Local Norte" (o null si no se sabe). */
export async function nombreDeLocal(localId: string | null): Promise<string | null> {
  if (!localId) return null
  const s = await estado()
  return s.info ? nombreLocal(s.info, localId) : null
}

/**
 * El local donde se carga un turno nuevo (null con 1 PC). `pedido`: el que eligió la pantalla
 * (sin pasar, el del selector de la Agenda). Solo el dueño carga turnos en otro local.
 */
export async function localParaTurnoNuevo(pedido?: string | null): Promise<string | null> {
  const s = await estado()
  if (!esMultilocal(s.info)) return null
  const mio = s.info!.localId
  const destino = pedido !== undefined ? pedido : await localVisto('agenda')
  if (destino && destino !== mio) {
    if (!esDueno()) throw new Error('Solo podés dar turnos en tu local.')
    if (!s.info!.locales.some(l => l.id === destino)) throw new Error('Ese local ya no está en la licencia.')
    return destino
  }
  if (!destino && esPcDeCasa(s.info)) throw new Error('Elegí arriba en qué local va el turno (con «Todos los locales» no se sabe).')
  return mio
}

/** Lanza si el turno es de otro local y quien lo cambia no es el dueño. */
export async function exigirLocalDelTurno(t: { localOrigen?: string | null }): Promise<void> {
  const s = await estado()
  if (!esMultilocal(s.info) || !t.localOrigen || t.localOrigen === s.info!.localId || esDueno()) return
  throw new Error(`Este turno es de ${nombreLocal(s.info!, t.localOrigen) ?? 'otro local'}: se cambia desde ese local.`)
}

/** Lanza si el turno es de otro local: se cobra en una caja de su local (también el dueño). */
export async function exigirCobrarAca(t: { localOrigen?: string | null }): Promise<void> {
  const s = await estado()
  if (!esMultilocal(s.info) || !t.localOrigen || t.localOrigen === s.info!.localId) return
  throw new Error(`Este turno es de ${nombreLocal(s.info!, t.localOrigen) ?? 'otro local'}: se cobra en una caja de ese local.`)
}
