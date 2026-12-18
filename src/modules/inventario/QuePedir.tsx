import { useCallback, useEffect, useMemo, useState } from 'react'
import { FilePlus2, Info } from 'lucide-react'
import { Boton, Segmentado, cabeceraTabla, panel } from '../../components/ui/kit'
import { cn } from '../../lib/utils'
import { aPesos, formatearPesos, porCantidad } from '../../lib/dinero'
import { usePermiso } from '../../lib/permisos'
import { toast } from '../../store/toastStore'
import { UNIDAD_ABREVIADA, permiteDecimales, type UnidadMedida } from '../../types/inventario'
import { calcularQuePedir, leerConfigQuePedir, type ConfigQuePedir, type Recomendacion } from '../../lib/quePedir'
import { ModalOrdenCompra } from '../proveedores/ModalOrdenCompra'
import type { ItemOrdenInput } from '../../store/proveedoresStore'

// Inventario → Qué pedir (desde 3.5.0): qué reponer y cuánto, agrupado por proveedor (el de la
// última compra o recepción). Cantidad sugerida editable y «Crear orden de compra» por proveedor.

const num = (n: number, dec = 1) => n.toLocaleString('es-AR', { maximumFractionDigits: dec })
const dias = (d: number) => (!Number.isFinite(d) ? '—' : d < 10 ? `${num(d)} días` : `${Math.round(d)} días`)

export const QuePedir = () => {
  const verCostos = usePermiso('inventario') === 'editar'
  const crearOrdenes = usePermiso('proveedores') === 'editar'
  const [lista, setLista] = useState<Recomendacion[] | null>(null)
  const [config, setConfig] = useState<ConfigQuePedir | null>(null)
  const [filtro, setFiltro] = useState<'pedir' | 'todos'>('pedir')
  const [cantidades, setCantidades] = useState<Record<number, string>>({})
  const [orden, setOrden] = useState<{ proveedorId: number | null; items: ItemOrdenInput[] } | null>(null)

  const cargar = useCallback(() => {
    void (async () => {
      try {
        const c = await leerConfigQuePedir()
        const r = await calcularQuePedir(c)
        setConfig(c); setLista(r)
        setCantidades(Object.fromEntries(r.map(x => [x.productoId, String(x.sugerida)])))
      } catch (e) { console.error('qué pedir', e); toast.error('No se pudo calcular qué pedir'); setLista([]) }
    })()
  }, [])
  useEffect(cargar, [cargar])

  const grupos = useMemo(() => {
    const visibles = (lista ?? []).filter(r => filtro === 'todos' || r.pedir)
    const m = new Map<string, { proveedorId: number | null; nombre: string; filas: Recomendacion[] }>()
    for (const r of visibles) {
      const k = r.proveedorId === null ? 'sin' : String(r.proveedorId)
      if (!m.has(k)) m.set(k, { proveedorId: r.proveedorId, nombre: r.proveedorNombre ?? 'Sin proveedor', filas: [] })
      m.get(k)!.filas.push(r)
    }
    // Sin proveedor al final.
    return [...m.values()].sort((a, b) => Number(a.proveedorId === null) - Number(b.proveedorId === null) || a.nombre.localeCompare(b.nombre))
  }, [lista, filtro])

  const cantidad = (r: Recomendacion) => {
    const n = Number((cantidades[r.productoId] ?? '').replace(',', '.'))
    return Number.isFinite(n) && n > 0 ? n : 0
  }
  const crear = (g: (typeof grupos)[number]) => {
    const items = g.filas.filter(r => cantidad(r) > 0).map(r => ({ productoId: r.productoId, cantidad: cantidad(r), precioCosto: aPesos(r.costo) }))
    if (!items.length) { toast.info('Poné la cantidad a pedir de al menos un producto'); return }
    setOrden({ proveedorId: g.proveedorId, items })
  }

  const paraPedir = (lista ?? []).filter(r => r.pedir).length

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-seccion text-texto-2">
          {lista === null ? 'Calculando…' : paraPedir
            ? `${paraPedir} producto${paraPedir === 1 ? '' : 's'} para pedir: se quedan sin stock antes de que llegue el pedido.`
            : 'Por ahora no hace falta pedir nada.'}
        </p>
        <Segmentado chico etiqueta="Qué mostrar" valor={filtro} onCambiar={setFiltro}
          opciones={[{ id: 'pedir', label: 'Para pedir' }, { id: 'todos', label: 'Todos con ventas' }]} />
      </div>

      {config && (
        <div className="flex items-start gap-2 rounded-control bg-superficie-suave px-3 py-2.5 text-[12.5px] leading-normal text-texto-2">
          <Info size={14} className="mt-0.5 shrink-0 text-texto-3" aria-hidden="true" />
          <span>
            Con las ventas de las últimas 8 semanas (más peso a las 2 últimas, solo los días que abre el local). Se recomienda pedir cuando los días que
            quedan no alcanzan para la demora del proveedor (si no hay datos, 3 días) más {config.seguridad} de seguridad. La cantidad cubre {config.diasCubrir} días.
            Se cambia en Configuración → Productos y stock → Stock y vencimientos.
          </span>
        </div>
      )}

      {lista !== null && grupos.length === 0 && (
        <section className={cn(panel, 'p-6 text-center text-[13px] text-texto-3')}>
          {lista.length === 0 ? 'Todavía no hay ventas de productos en las últimas 8 semanas.' : 'Nada para pedir. Mirá «Todos con ventas» para ver cuánto les queda.'}
        </section>
      )}

      {grupos.map(g => {
        const total = g.filas.reduce((s, r) => s + porCantidad(r.costo, cantidad(r)), 0)
        return (
          <section key={g.proveedorId ?? 'sin'} className={cn(panel, 'flex flex-col gap-2 p-5')}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-[15px] font-semibold">{g.nombre}</h2>
                <p className="text-[12px] text-texto-2">
                  {g.filas.length} producto{g.filas.length === 1 ? '' : 's'}
                  {g.proveedorId !== null && ` · demora ${dias(g.filas[0].demora)}`}
                  {verCostos && total > 0 && <> · aprox. <span className="font-mono">{formatearPesos(total)}</span></>}
                </p>
              </div>
              {crearOrdenes && (
                <Boton principal onClick={() => crear(g)}><FilePlus2 size={14} />Crear orden de compra</Boton>
              )}
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-[13px]">
                <thead>
                  <tr className={cabeceraTabla}>
                    <th className="py-2 pr-2 font-normal">Producto</th>
                    <th className="px-2 py-2 text-right font-normal">Stock</th>
                    <th className="px-2 py-2 text-right font-normal">Días que quedan</th>
                    <th className="px-2 py-2 text-right font-normal">Vende por día</th>
                    {verCostos && <th className="px-2 py-2 text-right font-normal">Último costo</th>}
                    <th className="py-2 pl-2 text-right font-normal">Pedir</th>
                  </tr>
                </thead>
                <tbody>
                  {g.filas.map(r => {
                    const u = UNIDAD_ABREVIADA[r.unidadMedida as UnidadMedida] ?? ''
                    return (
                      <tr key={r.productoId} className="border-b border-borde last:border-0">
                        <td className="py-2 pr-2">{r.nombre}{r.pack ? <span className="ml-1.5 text-[12px] text-texto-3">pack de {r.pack}</span> : null}</td>
                        <td className="px-2 py-2 text-right font-mono">{num(r.stock, 3)} {u}</td>
                        <td className={cn('px-2 py-2 text-right font-mono', r.diasQuedan <= 2 ? 'font-semibold text-error' : r.pedir ? 'text-alerta' : 'text-texto-2')}>{dias(r.diasQuedan)}</td>
                        <td className="px-2 py-2 text-right font-mono text-texto-2">{num(r.ventaDia, 2)} {u}</td>
                        {verCostos && <td className="px-2 py-2 text-right font-mono text-texto-2">{r.costo ? formatearPesos(r.costo) : '—'}</td>}
                        <td className="py-2 pl-2 text-right">
                          <input value={cantidades[r.productoId] ?? ''} aria-label={`Cantidad a pedir de ${r.nombre}`}
                            onChange={e => setCantidades(c => ({ ...c, [r.productoId]: e.target.value.replace(permiteDecimales(r.unidadMedida as UnidadMedida) ? /[^\d,.]/g : /\D/g, '') }))}
                            inputMode="decimal" className="h-8 w-20 rounded-control border border-borde-fuerte bg-superficie px-2 text-right font-mono text-[13px] outline-none focus:border-texto" />
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </section>
        )
      })}

      <ModalOrdenCompra open={orden !== null} proveedorInicial={orden?.proveedorId ?? null} itemsIniciales={orden?.items}
        onClose={() => { setOrden(null); cargar() }} />
    </div>
  )
}
