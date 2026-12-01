import { useCallback, useEffect, useState } from 'react'
import { PauseCircle } from 'lucide-react'
import { usePosStore } from '../../store/posStore'
import { useSessionStore } from '../../store/sessionStore'
import { useAtajosStore } from '../../store/atajosStore'
import { toast } from '../../store/toastStore'
import { formatearPesos } from '../../lib/dinero'
import { useEdicion } from '../../lib/permisos'
import { cn } from '../../lib/utils'
import { dejarEnEspera, retomarVenta, ventasEnEspera, type VentaEnEspera } from '../../lib/ventasEnEspera'
import { Boton, Dialogo, campo, etiqueta } from '../../components/ui/kit'

// Ventas en espera en el POS (desde 2.9.0): "Poner en espera" (F8) con un nombre opcional y la
// lista arriba del carrito para retomarlas con un toque. Retomar con el carrito lleno pregunta si
// poner la actual en espera.

const hora = (iso: string) => new Date(iso).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', hour12: false })

/** Avisa a la lista que cambió (al poner en espera o retomar). */
const avisar = () => window.dispatchEvent(new Event('ventas-en-espera'))

/** Botón "Poner en espera" (también F8) y su diálogo con el nombre opcional. */
export const BotonEnEspera = () => {
  const vacio = usePosStore(s => s.carrito.length === 0)
  const ed = useEdicion('punto-venta')
  const pedido = useAtajosStore(s => s.pedidoEspera)
  const [abierto, setAbierto] = useState(false)
  const [nombre, setNombre] = useState('')
  const [guardando, setGuardando] = useState(false)

  useEffect(() => { if (pedido > 0 && usePosStore.getState().carrito.length > 0) { setNombre(''); setAbierto(true) } }, [pedido])

  const guardar = async (e?: React.FormEvent) => {
    e?.preventDefault()
    setGuardando(true)
    try {
      await dejarEnEspera(useSessionStore.getState().usuario?.nombre ?? 'Sistema', nombre)
      toast.success(nombre.trim() ? `«${nombre.trim()}» quedó en espera` : 'Venta en espera')
      setAbierto(false)
      avisar()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'No se pudo poner en espera')
    } finally { setGuardando(false) }
  }

  return (
    <>
      <button type="button" onClick={() => { setNombre(''); setAbierto(true) }} disabled={vacio || 'disabled' in ed} title="Poner en espera (F8)"
        className="h-[34px] shrink-0 rounded-pastilla border border-borde-fuerte px-3 text-[13px] text-texto hover:bg-superficie-suave disabled:opacity-40">
        En espera <kbd className="ml-1 rounded-[4px] bg-superficie-suave px-1 font-mono text-[10px] text-texto-2">F8</kbd>
      </button>
      <Dialogo abierto={abierto} titulo="Poner la venta en espera" onCerrar={() => setAbierto(false)} ancho="w-[380px]"
        acciones={<>
          <Boton onClick={() => setAbierto(false)} disabled={guardando}>Cancelar</Boton>
          <Boton principal onClick={() => void guardar()} disabled={guardando}>{guardando ? 'Guardando…' : 'Poner en espera'}</Boton>
        </>}>
        <form onSubmit={e => void guardar(e)} className="flex flex-col gap-2 pb-1">
          <label className={etiqueta}>Nombre (opcional)
            <input value={nombre} onChange={e => setNombre(e.target.value)} maxLength={40} autoFocus placeholder="Señora de rojo" className={campo} />
          </label>
          <span className="text-[12px] text-texto-3">La venta queda guardada tal como está y el POS queda libre para el próximo cliente. Se retoma con un toque desde la lista.</span>
        </form>
      </Dialogo>
    </>
  )
}

/** Lista de ventas en espera, arriba del carrito. */
export const ListaEnEspera = () => {
  const vacio = usePosStore(s => s.carrito.length === 0)
  const procesando = usePosStore(s => s.procesando)
  const ed = useEdicion('punto-venta')
  const [ventas, setVentas] = useState<VentaEnEspera[]>([])
  const [cambiar, setCambiar] = useState<VentaEnEspera | null>(null)

  const cargar = useCallback(() => { ventasEnEspera().then(setVentas).catch(e => console.error('ventas en espera', e)) }, [])
  useEffect(() => { cargar() }, [cargar, vacio, procesando])
  useEffect(() => { window.addEventListener('ventas-en-espera', cargar); return () => window.removeEventListener('ventas-en-espera', cargar) }, [cargar])

  if (ventas.length === 0) return null

  const retomar = async (v: VentaEnEspera, guardarActual: boolean) => {
    try {
      if (guardarActual) await dejarEnEspera(useSessionStore.getState().usuario?.nombre ?? 'Sistema', null)
      await retomarVenta(v.id)
      setCambiar(null)
      cargar()
      toast.success(`Retomaste ${v.nombre ? `«${v.nombre}»` : `la venta de las ${hora(v.creadoEn)}`}`)
    } catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo retomar la venta') }
  }

  return (
    <div data-ayuda="ventas-en-espera" className="flex shrink-0 flex-col gap-1.5 border-b border-borde px-5 py-3">
      <span className="flex items-center gap-1.5 font-mono text-etiqueta uppercase text-texto-3"><PauseCircle size={12} aria-hidden="true" />En espera ({ventas.length})</span>
      <div className="flex flex-wrap gap-1.5">
        {ventas.map(v => (
          <button key={v.id} type="button" disabled={'disabled' in ed} onClick={() => (vacio ? void retomar(v, false) : setCambiar(v))}
            title={`De ${v.empleadoNombre} · tocá para retomarla`}
            className={cn('flex items-center gap-2 rounded-tarjeta border border-borde-fuerte bg-superficie px-2.5 py-1.5 text-left text-[12px] hover:border-texto disabled:opacity-40')}>
            <span className="font-medium">{v.nombre || hora(v.creadoEn)}</span>
            <span className="text-texto-2">{v.productos} prod.</span>
            <span className="font-mono">{formatearPesos(v.total, { sinCentavosSiCero: true })}</span>
          </button>
        ))}
      </div>
      <Dialogo abierto={cambiar !== null} titulo="Retomar otra venta" onCerrar={() => setCambiar(null)} ancho="w-[400px]"
        acciones={<>
          <Boton onClick={() => setCambiar(null)}>Cancelar</Boton>
          <Boton principal onClick={() => cambiar && void retomar(cambiar, true)}>Poner la actual en espera y retomar</Boton>
        </>}>
        <p className="pb-1 text-[13px] text-texto-2">Hay una venta en curso. ¿La ponemos en espera para retomar {cambiar?.nombre ? `«${cambiar.nombre}»` : 'la otra'}?</p>
      </Dialogo>
    </div>
  )
}
