// Reglas del PIN secreto (desde 2.7.0): 4 a 6 números, sin secuencias (1234, 9876) ni todos
// iguales (1111). El DNI identifica; el PIN confirma. Nunca se guarda en claro.

export const PIN_MIN = 4
export const PIN_MAX = 6

/** Mensaje para mostrar si el PIN no sirve, o null si está bien. */
export function problemaDelPin(pin: string): string | null {
  if (!/^\d+$/.test(pin)) return 'El PIN son solo números.'
  if (pin.length < PIN_MIN || pin.length > PIN_MAX) return `El PIN tiene que tener de ${PIN_MIN} a ${PIN_MAX} números.`
  if (/^(\d)\1+$/.test(pin)) return 'No uses el mismo número repetido (como 1111).'
  const d = pin.split('').map(Number)
  const paso = d[1] - d[0]
  if ((paso === 1 || paso === -1) && d.every((n, i) => i === 0 || n - d[i - 1] === paso)) return 'No uses números seguidos (como 1234 o 4321).'
  return null
}

export const esPinValido = (pin: string) => problemaDelPin(pin) === null

/** "30123456" → "30.123.456" (para mostrar el DNI mientras se escribe). */
export function dniConPuntos(dni: string): string {
  const d = dni.replace(/\D/g, '')
  return d.replace(/\B(?=(\d{3})+(?!\d))/g, '.')
}
