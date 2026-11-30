import { useEffect, useState } from 'react'
import { leerUmbralDescuento, nivelActual, UMBRAL_POR_DEFECTO, type NivelAccion } from '../../lib/autorizacion'
import { useAuthGlobalStore } from '../../store/authGlobalStore'

// Lo que la venta necesita saber de los permisos de quien atiende (42e): el límite de descuento sin
// PIN (Usuarios y permisos → "Descuento mayor al X %") y si puede cambiar precios en la venta.

export interface PermisosVenta { umbral: number; precio: NivelAccion }

export function usePermisosVenta(): PermisosVenta {
  const usuario = useAuthGlobalStore(s => s.usuario)
  const [p, setP] = useState<PermisosVenta>({ umbral: UMBRAL_POR_DEFECTO, precio: 'autorizacion' })
  useEffect(() => {
    let vivo = true
    void Promise.all([leerUmbralDescuento().catch(() => UMBRAL_POR_DEFECTO), nivelActual('cambiar_precio_pos').catch(() => 'no_puede' as const)])
      .then(([umbral, precio]) => { if (vivo) setP({ umbral, precio }) })
    return () => { vivo = false }
  }, [usuario])
  return p
}
