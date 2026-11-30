import { useEffect } from 'react'
import { soporteVigente } from '../../lib/licencia'
import { hayConectorEnEstaPc, vueltaConectores } from '../../lib/conectores/procesar'
import { useInventarioStore } from '../../store/inventarioStore'
import { toast } from '../../store/toastStore'

// Conectores (42): en la PC que procesa Tiendanube o Mercado Libre, cada 30 segundos lee las órdenes
// y los cambios que llegaron y publica el stock y los precios pendientes. Sin internet no hace nada
// (la cola se acumula y sale al volver). No muestra nada salvo el aviso de ventas online nuevas.

const CADA_MS = 30_000

export const ServicioConectores = () => {
  useEffect(() => {
    let vivo = true
    const vuelta = async () => {
      try {
        if (!vivo || !soporteVigente() || !await hayConectorEnEstaPc()) return
        const r = await vueltaConectores()
        if (!vivo) return
        if (r.ordenes) toast.info(r.ordenes === 1 ? 'Entró una venta online: ya está registrada en Velora.' : `Entraron ${r.ordenes} ventas online: ya están registradas en Velora.`)
        if (r.ordenes || r.productos) void useInventarioStore.getState().cargarProductos().catch(() => {})
      } catch (e) { console.error('conectores: vuelta', e) }
    }
    const inicio = setTimeout(() => void vuelta(), 8_000)
    const t = setInterval(() => void vuelta(), CADA_MS)
    return () => { vivo = false; clearTimeout(inicio); clearInterval(t) }
  }, [])
  return null
}
