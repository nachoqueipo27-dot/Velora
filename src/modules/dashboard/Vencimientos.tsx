import { useCallback, useEffect, useState } from 'react'
import { cn } from '../../lib/utils'
import { darDeBajaLote, lotesPorVencer, type LoteConProducto } from '../../lib/lotes'
import { AYUDA_SOLO_VER, usePermiso } from '../../lib/permisos'
import { toast } from '../../store/toastStore'
import { useInventarioStore } from '../../store/inventarioStore'
import { UNIDAD_ABREVIADA, permiteDecimales, type UnidadMedida } from '../../types/inventario'

const cant = (n: number, u: string) =>
  `${n.toLocaleString('es-AR', { maximumFractionDigits: 3 })}${permiteDecimales(u as UnidadMedida) ? ` ${UNIDAD_ABREVIADA[u as UnidadMedida]}` : ''}`
const fecha = (iso: string | null) => (iso ? iso.split('-').reverse().join('/') : '—')
const textoDias = (d: number) =>
  d < 0 ? `Venció hace ${-d} día${d === -1 ? '' : 's'}` : d === 0 ? 'Vence hoy' : `Faltan ${d} día${d === 1 ? '' : 's'}`

type Lista = 'porVencer' | 'vencidos'

/** Inicio: tarjeta "Por vencer (N) · Vencidos (N)" de los lotes con stock; abre la lista. */
export const Vencimientos = () => {
  const [datos, setDatos] = useState<{ porVencer: LoteConProducto[]; vencidos: LoteConProducto[]; dias: number } | null>(null)
  const [abierta, setAbierta] = useState<Lista | null>(null)
  const [bajando, setBajando] = useState<number | null>(null)
  const puedeBaja = usePermiso('inventario') === 'editar'

  const cargar = useCallback(() => {
    lotesPorVencer().then(setDatos).catch(e => console.error('lotes por vencer', e))
  }, [])
  useEffect(cargar, [cargar])

  if (!datos || (datos.porVencer.length === 0 && datos.vencidos.length === 0)) return null

  const darDeBaja = async (l: LoteConProducto) => {
    setBajando(l.id)
    try {
      await darDeBajaLote(l.id)
      void useInventarioStore.getState().cargarProductos()
      toast.success(`Lote ${l.codigo || `#${l.id}`} de ${l.productoNombre} dado de baja`)
      cargar()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'No se pudo dar de baja')
    } finally {
      setBajando(null)
    }
  }

  const lista = abierta ? datos[abierta] : []

  return (
    <>
      <div className="flex flex-wrap items-center gap-3 rounded-tarjeta border border-borde bg-superficie px-4 py-3 text-cuerpo text-texto">
        <span className="flex-[1_1_220px] text-seccion font-semibold">Vencimientos</span>
        <button type="button" onClick={() => setAbierta('porVencer')} disabled={datos.porVencer.length === 0}
          className="h-9 rounded-pastilla border border-borde-fuerte bg-superficie px-3.5 font-medium text-alerta hover:bg-alerta-suave disabled:text-texto-3 disabled:hover:bg-superficie">
          Por vencer ({datos.porVencer.length})
        </button>
        <button type="button" onClick={() => setAbierta('vencidos')} disabled={datos.vencidos.length === 0}
          className="h-9 rounded-pastilla border border-borde-fuerte bg-superficie px-3.5 font-medium text-error hover:bg-acento-suave disabled:text-texto-3 disabled:hover:bg-superficie">
          Vencidos ({datos.vencidos.length})
        </button>
      </div>

      {abierta && (
        <div className="fixed inset-0 z-[950] flex items-center justify-center bg-texto/30 p-6" onMouseDown={e => { if (e.target === e.currentTarget) setAbierta(null) }}>
          <div role="dialog" aria-modal="true" className="flex max-h-[80vh] w-[760px] max-w-full flex-col gap-4 overflow-hidden rounded-panel border border-borde bg-superficie p-6 text-cuerpo text-texto">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-titulo font-semibold">{abierta === 'vencidos' ? 'Lotes vencidos' : `Por vencer en los próximos ${datos.dias} días`}</h3>
                <p className="mt-0.5 text-[13px] text-texto-2">
                  {abierta === 'vencidos'
                    ? 'Siguen sumando stock. Si no se pueden vender, dalos de baja: se descuentan con un ajuste.'
                    : 'Al vender, Velora descuenta primero del lote que vence antes.'}
                </p>
              </div>
              <button type="button" onClick={() => setAbierta(null)} aria-label="Cerrar"
                className="h-9 w-9 shrink-0 rounded-pastilla border border-borde-fuerte text-[16px] text-texto-2 hover:text-texto">×</button>
            </div>
            <div className="min-h-0 flex-1 overflow-auto rounded-tarjeta border border-borde">
              {lista.length === 0 ? <div className="p-6 text-center text-texto-2">No hay lotes en esta lista.</div> : (
                <table className="w-full border-collapse tabular-nums">
                  <thead><tr className="border-b border-borde text-left font-mono text-[11px] uppercase text-texto-3">
                    <th className="px-3 py-2 font-normal">Producto</th><th className="px-2 py-2 font-normal">Lote</th>
                    <th className="px-2 py-2 font-normal">Vence</th><th className="px-2 py-2 text-right font-normal">Cantidad</th>
                    <th className="px-2 py-2 font-normal">Días</th><th className="w-28" />
                  </tr></thead>
                  <tbody>
                    {lista.map(l => (
                      <tr key={l.id} className="border-b border-borde last:border-0">
                        <td className="px-3 py-2 font-medium">{l.productoNombre}</td>
                        <td className="px-2 py-2 font-mono">{l.codigo || '—'}</td>
                        <td className="px-2 py-2">{fecha(l.vencimiento)}</td>
                        <td className="px-2 py-2 text-right">{cant(l.cantidadActual, l.unidadMedida)}</td>
                        <td className={cn('px-2 py-2 text-[13px]', l.dias < 0 ? 'text-error' : 'text-alerta')}>{textoDias(l.dias)}</td>
                        <td className="px-3 py-2 text-right">
                          <button type="button" onClick={() => void darDeBaja(l)} disabled={!puedeBaja || bajando !== null}
                            title={puedeBaja ? 'Saca este lote del stock con un ajuste' : AYUDA_SOLO_VER}
                            className="h-8 rounded-pastilla border border-borde-fuerte px-3 text-[12px] font-medium hover:bg-superficie-suave disabled:opacity-40">
                            {bajando === l.id ? 'Dando de baja…' : 'Dar de baja'}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  )
}
