import { useEffect } from 'react'
import { procesoDiarioFidelidad } from '../../lib/fidelidad/procesos'

// Fidelidad (42c): una vez por día (al rato de abrir Velora y después cada hora revisa si cambió el
// día) vencen los sellos y puntos de quien no sumó en el plazo, se rehacen las métricas de las
// clientas y los niveles suben o bajan. Es idempotente: no importa cuántas PCs lo corran.

const CADA_MS = 60 * 60 * 1000

export const ServicioFidelidad = () => {
  useEffect(() => {
    let vivo = true
    const vuelta = async () => {
      if (!vivo) return
      try { await procesoDiarioFidelidad() } catch (e) { console.error('fidelidad: proceso del día', e) }
    }
    const inicio = setTimeout(() => void vuelta(), 20_000)
    const t = setInterval(() => void vuelta(), CADA_MS)
    return () => { vivo = false; clearTimeout(inicio); clearInterval(t) }
  }, [])
  return null
}
