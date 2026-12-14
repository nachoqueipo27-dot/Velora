// Salir de una pantalla con cambios sin guardar (53: el plano del salón). La pantalla pone una
// guardia mientras tiene cambios; el menú, los atajos y Configuración la consultan antes de irse.
// La guardia pregunta (y devuelve si se puede salir). Una sola a la vez: la de la pantalla abierta.

type Guardia = () => boolean
let guardia: Guardia | null = null

/** Pone la guardia; devuelve cómo quitarla. */
export function ponerGuardiaSalida(g: Guardia): () => void {
  guardia = g
  return () => { if (guardia === g) guardia = null }
}

/** ¿Se puede salir? (pregunta si hay cambios sin guardar). Si dice que sí, la guardia se quita. */
export function puedeSalir(): boolean {
  if (!guardia) return true
  const si = guardia()
  if (si) guardia = null
  return si
}
