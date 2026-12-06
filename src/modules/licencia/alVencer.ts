import { useEffect, useRef } from 'react'
import { getDb } from '../../db'
import { dejarEnEspera, retomarVenta } from '../../lib/ventasEnEspera'
import { usePosStore } from '../../store/posStore'
import { useAuthGlobalStore } from '../../store/authGlobalStore'
import { toast } from '../../store/toastStore'
import { fechaLarga } from '../../lib/vencimiento'
import type { EstadoLicencia } from '../../lib/licencia'

// Licencia mensual (47): qué pasa con lo que estaba a medio hacer.
//  - Al vencer con Velora abierta: la venta a medio cobrar queda en espera (tal cual) y la caja
//    abierta sigue abierta. La pantalla de antes no se pierde (la navegación queda en memoria).
//  - Al renovarse: "Licencia renovada hasta el …" y la venta vuelve al punto de venta.

export const NOMBRE_ESPERA = 'Al vencer la licencia'

async function guardarVentaAbierta(): Promise<void> {
  if (!usePosStore.getState().carrito.length) return
  await dejarEnEspera(useAuthGlobalStore.getState().usuario?.nombre ?? 'Velora', NOMBRE_ESPERA)
}

async function retomarVentaGuardada(): Promise<void> {
  if (usePosStore.getState().carrito.length) return
  const db = await getDb()
  const [f] = await db.select<{ id: number }[]>('SELECT id FROM ventas_en_espera WHERE nombre = ? ORDER BY id DESC LIMIT 1', [NOMBRE_ESPERA])
  if (f) await retomarVenta(f.id)
}

export function useAlVencerYRenovar(estado: EstadoLicencia | null): void {
  const antes = useRef<EstadoLicencia['tipo'] | null>(null)
  useEffect(() => {
    const previo = antes.current
    antes.current = estado?.tipo ?? null
    if (previo === 'activa' && estado?.tipo === 'vencida') {
      void guardarVentaAbierta().catch(e => console.error('licencia: venta en espera', e))
    }
    if (previo === 'vencida' && estado?.tipo === 'activa') {
      toast.success(estado.datos.vence ? `Licencia renovada hasta el ${fechaLarga(estado.datos.vence)}` : 'Licencia renovada')
      void retomarVentaGuardada().catch(e => console.error('licencia: retomar venta', e))
    }
  }, [estado])
}
