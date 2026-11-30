// Teclado de "Cuánto pesa" (42e; 43: el lector de códigos con la ventana abierta).
// Una persona no teclea dos números a menos de 30 ms; el lector USB sí (ver useLectorCodigos).
// Si llega una ráfaga así, la ventana se cierra sin agregar nada: se descartan los dígitos (también
// el primero, que ya se había escrito) y el lector procesa la etiqueta como siempre. Mientras dura la
// ráfaga, ni los números ni el Enter cuentan: nunca entra un peso armado con los números de un código.

export const RAFAGA_MS = 30
/** Sin teclas por este tiempo después de una ráfaga: la ventana se cierra (lectores sin Enter). */
export const FIN_RAFAGA_MS = 150

export interface EstadoPeso {
  texto: string
  /** Momento de la última tecla (ms, performance.now()). */
  ultima: number
  /** Viene una ráfaga del lector: la ventana se va a cerrar sin agregar. */
  rafaga: boolean
}
export const PESO_INICIAL: EstadoPeso = { texto: '', ultima: -Infinity, rafaga: false }

export type AccionPeso = 'nada' | 'agregar' | 'cerrar'

/** Una tecla del teclado de la pantalla ('0'…'9', ',' o '⌫'): arma el peso en kg, hasta 3 decimales. */
export function escribirPeso(s: string, t: string): string {
  if (t === '⌫') return s.slice(0, -1)
  if (t === ',') return s.includes(',') ? s : (s || '0') + ','
  const [, dec] = s.split(',')
  if (dec !== undefined && dec.length >= 3) return s
  if (s === '0') return t
  return s.length >= 7 ? s : s + t
}

/** El peso escrito, en kg (0 si no hay nada o no es válido). */
export function kgDe(texto: string): number {
  const kg = Number((texto || '0').replace(',', '.'))
  return Number.isFinite(kg) && kg > 0 ? Math.round(kg * 1000) / 1000 : 0
}

/** Una tecla del teclado de la PC. Devuelve el estado nuevo y qué hacer (agregar el peso o cerrar). */
export function teclaPeso(e: EstadoPeso, key: string, ahora: number): { estado: EstadoPeso; accion: AccionPeso } {
  const rapida = ahora - e.ultima < RAFAGA_MS
  if (key === 'Escape') return { estado: e, accion: 'cerrar' }
  if (e.rafaga) {
    // Sigue la ráfaga (o su Enter): no se escribe ni se agrega nada.
    return { estado: { ...e, ultima: ahora }, accion: 'nada' }
  }
  if (key === 'Enter') return { estado: e, accion: kgDe(e.texto) > 0 ? 'agregar' : 'nada' }
  const caracter = /^[0-9]$/.test(key) ? key : key === ',' || key === '.' ? ',' : key === 'Backspace' ? '⌫' : null
  if (caracter === null) return { estado: e, accion: 'nada' }
  if (rapida && caracter !== '⌫') return { estado: { texto: '', ultima: ahora, rafaga: true }, accion: 'nada' }
  return { estado: { ...e, texto: escribirPeso(e.texto, caracter), ultima: ahora }, accion: 'nada' }
}
