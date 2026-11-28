// "Ding-ding" de dos notas generado por Velora (sin archivo de audio): "Gracias" y "Recibimos tu
// transferencia" en la pantalla del cliente. Volumen de 0 a 100.

let ctx: AudioContext | null = null

export function sonarDingDing(volumen: number): void {
  const v = Math.max(0, Math.min(100, volumen)) / 100
  if (v <= 0) return
  try {
    const C = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
    if (!C) return
    ctx ??= new C()
    if (ctx.state === 'suspended') void ctx.resume()
    const now = ctx.currentTime
    for (const [f, d] of [[880, 0], [1318.5, 0.14]] as const) {
      const o = ctx.createOscillator()
      const g = ctx.createGain()
      o.type = 'sine'; o.frequency.value = f
      g.gain.setValueAtTime(0.0001, now + d)
      g.gain.exponentialRampToValueAtTime(Math.max(0.0002, 0.3 * v), now + d + 0.02)
      g.gain.exponentialRampToValueAtTime(0.0001, now + d + 0.6)
      o.connect(g); g.connect(ctx.destination); o.start(now + d); o.stop(now + d + 0.65)
    }
  } catch { /* sin audio */ }
}
