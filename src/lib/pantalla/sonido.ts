import { usarSalida } from './audio'

// "Ding-ding" de dos notas generado por Velora (sin archivo de audio): "Gracias" y "Recibimos tu
// transferencia" en la pantalla del cliente. Volumen de 0 a 100.
// 38c: por la salida de audio de esa pantalla ('' = la predeterminada de Windows). Un contexto por
// salida (cambiar la salida de uno en uso cortaría lo que está sonando).

const contextos = new Map<string, AudioContext>()

function contexto(salida: string): AudioContext | null {
  const C = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
  if (!C) return null
  let ctx = contextos.get(salida)
  if (!ctx) {
    ctx = new C()
    if (salida) void usarSalida(ctx, salida)
    contextos.set(salida, ctx)
  }
  if (ctx.state === 'suspended') void ctx.resume()
  return ctx
}

function notas(volumen: number, salida: string, lista: readonly (readonly [frecuencia: number, desde: number, dura: number])[]) {
  const v = Math.max(0, Math.min(100, volumen)) / 100
  if (v <= 0) return
  try {
    const ctx = contexto(salida)
    if (!ctx) return
    const now = ctx.currentTime
    for (const [f, d, dura] of lista) {
      const o = ctx.createOscillator()
      const g = ctx.createGain()
      o.type = 'sine'; o.frequency.value = f
      g.gain.setValueAtTime(0.0001, now + d)
      g.gain.exponentialRampToValueAtTime(Math.max(0.0002, 0.3 * v), now + d + 0.02)
      g.gain.exponentialRampToValueAtTime(0.0001, now + d + dura)
      o.connect(g); g.connect(ctx.destination); o.start(now + d); o.stop(now + d + dura + 0.05)
    }
  } catch { /* sin audio */ }
}

export function sonarDingDing(volumen: number, salida = ''): void {
  notas(volumen, salida, [[880, 0, 0.6], [1318.5, 0.14, 0.6]])
}

/** "Probar sonido" (38c): un tono corto, distinto del ding, por esa salida (aunque el volumen esté muy bajo). */
export function sonarPrueba(volumen: number, salida = ''): void {
  notas(Math.max(volumen, 30), salida, [[660, 0, 0.35], [660, 0.45, 0.35]])
}
