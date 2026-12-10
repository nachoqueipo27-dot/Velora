// Reservas online (48): aviso de que cambió algo de la agenda que se publica en internet. Lo
// escuchan las reservas online (lib/agenda/reservasOnline) para volver a publicar; acá no se
// importa nada de ellas, así turnos, servicios y profesionales no dependen de la red.
//  - servicios y profesionales: al guardar un servicio o un empleado;
//  - jornadas y ocupado: al crear, mover o cancelar un turno o un bloqueo.

export type ParteReservas = 'servicios' | 'profesionales' | 'jornadas' | 'ocupado'
type Oyente = (partes: ParteReservas[]) => void

const oyentes = new Set<Oyente>()

/** Escucha los cambios. Devuelve con qué dejar de escuchar. */
export function alCambiarAgenda(f: Oyente): () => void {
  oyentes.add(f)
  return () => { oyentes.delete(f) }
}

/** Avisa que cambió algo (nunca lanza). */
export function avisarCambioAgenda(...partes: ParteReservas[]): void {
  for (const f of oyentes) {
    try { f(partes) } catch (e) { console.error('reservas online: aviso de cambio', e) }
  }
}

/** Turnos y bloqueos: cambian los horarios libres. */
export const cambioDeHorarios = () => avisarCambioAgenda('jornadas', 'ocupado')
